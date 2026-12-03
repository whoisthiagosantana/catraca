// Cancelamento de evento (R11): gestão, transições dos ingressos, resposta tardia do gateway,
// efeitos na vitrine, na API e em "Meus ingressos", e isolamento (R13).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { pool, query } from '../src/db.ts';
import { ALREADY_CANCELLED_MESSAGE, cancelEvent, DRAFT_MESSAGE } from '../src/domain/cancel.ts';
import { CANCELLED_MESSAGE } from '../src/domain/events.ts';
import { occupiedSeats } from '../src/domain/occupancy.ts';
import { listOnSaleWithSeats } from '../src/domain/sales.ts';
import { answer, BUYER, partnerBuy, partnerEvent, partnerPurchase, partnerTicket } from './api-helpers.ts';
import { createEventAs, eventForm } from './event-helpers.ts';
import { useTestApp } from './helpers.ts';
import type { Client } from './helpers.ts';
import {
  answerGateway,
  buyAs,
  CARD,
  createTicket,
  publishedEvent,
  setGatewayDelay,
  statusOf,
  userIdOf,
  waitForStatus,
  withGatewayWorker,
} from './ticket-helpers.ts';

const app = useTestApp();

const managePath = (eventId: string) => `/organizador/eventos/${eventId}`;
const cancelPath = (eventId: string) => `${managePath(eventId)}/cancelar`;

async function cancelAs(organizer: Client, eventId: string): Promise<void> {
  const response = await organizer.post(cancelPath(eventId));
  assert.equal(response.status, 303, response.text);
  assert.equal(response.location, managePath(eventId));
}

async function snapshot() {
  return {
    events: (await query('SELECT * FROM events ORDER BY id')).rows,
    tickets: (await query('SELECT * FROM tickets ORDER BY id')).rows,
  };
}

async function cancelledAt(eventId: string): Promise<Date | null> {
  const result = await query<{ at: Date | null }>('SELECT cancelled_at AS at FROM events WHERE id = $1', [eventId]);
  return result.rows[0]!.at;
}

describe('gestão', () => {
  test('só o evento publicado e não cancelado mostra o botão; cancelar redireciona e não há volta', async () => {
    const alice = await app.loginAs('alice');
    const draft = await createEventAs(alice);
    const draftPage = (await alice.get(managePath(draft))).text;
    assert.ok(!draftPage.includes('/cancelar'));
    assert.ok(!draftPage.includes('Cancelar evento'));

    const id = await publishedEvent(app);
    const before = (await alice.get(managePath(id))).text;
    assert.ok(before.includes(`action="${cancelPath(id)}"`));
    assert.ok(before.includes('Cancelar evento'));

    await cancelAs(alice, id);
    assert.ok(await cancelledAt(id));
    const after = await alice.get(managePath(id));
    assert.equal(after.status, 200);
    assert.ok(after.text.includes('<dd data-field="state">cancelado</dd>'));
    for (const action of ['/editar', '/publicar', '/cancelar']) assert.ok(!after.text.includes(action), action);
    assert.equal(await cancelledAt(draft), null);
  });

  test('rascunho, repetição, edição e publicação do cancelado dão 409 sem mudar nada', async () => {
    const alice = await app.loginAs('alice');
    const draft = await createEventAs(alice);
    const id = await publishedEvent(app);
    await createTicket({ eventId: id });
    await cancelAs(alice, id);
    const initial = await snapshot();

    const attempts: [string, Record<string, string>, string][] = [
      [cancelPath(draft), {}, DRAFT_MESSAGE],
      [cancelPath(id), {}, ALREADY_CANCELLED_MESSAGE],
      [`${managePath(id)}/editar`, eventForm({ name: 'Outro' }), CANCELLED_MESSAGE],
      [`${managePath(id)}/publicar`, {}, CANCELLED_MESSAGE],
    ];
    for (const [path, form, message] of attempts) {
      const response = await alice.post(path, form);
      assert.equal(response.status, 409, path);
      assert.ok(response.text.includes(message), `${path} → ${message}`);
    }
    assert.deepEqual(await snapshot(), initial);
  });

  test('cancelamentos simultâneos: um vale e os outros são recusados', async () => {
    const id = await publishedEvent(app);
    const alice = await app.loginAs('alice');
    const responses = await Promise.all(Array.from({ length: 5 }, () => alice.post(cancelPath(id))));
    assert.deepEqual(responses.map((response) => response.status).sort(), [303, 409, 409, 409, 409]);
  });

  test('evento inexistente: o domínio responde not_found', async () => {
    assert.deepEqual(await cancelEvent('evt_000000000000000000000000'), { ok: false, error: 'not_found' });
  });
});

describe('ingressos', () => {
  test('confirmados viram estornados, pendentes viram cancelados e o resto não muda', async () => {
    const id = await publishedEvent(app, { capacity: '10' });
    const other = await publishedEvent(app, { capacity: '10' });
    const cases = [
      { ticket: await createTicket({ eventId: id, status: 'confirmed' }), expected: 'refunded' },
      { ticket: await createTicket({ eventId: id, status: 'confirmed', checkedIn: true }), expected: 'refunded' },
      { ticket: await createTicket({ eventId: id, status: 'confirmed', channel: 'partner' }), expected: 'refunded' },
      { ticket: await createTicket({ eventId: id }), expected: 'cancelled' },
      { ticket: await createTicket({ eventId: id, channel: 'partner' }), expected: 'cancelled' },
      { ticket: await createTicket({ eventId: id, status: 'declined' }), expected: 'declined' },
      { ticket: await createTicket({ eventId: other, status: 'confirmed' }), expected: 'confirmed' },
      { ticket: await createTicket({ eventId: other }), expected: 'pending' },
    ];

    assert.deepEqual(await cancelEvent(id), { ok: true });

    for (const { ticket, expected } of cases) assert.equal(await statusOf(ticket.id), expected, ticket.id);
    assert.equal(await occupiedSeats(pool, id), 0);
    assert.equal(await occupiedSeats(pool, other), 2);
    assert.equal(await cancelledAt(other), null);
    const { rows } = await query('SELECT checked_in_at FROM tickets WHERE id = $1', [cases[1]!.ticket.id]);
    assert.ok(rows[0].checked_in_at, 'o check-in registrado é preservado');
  });

  test('resposta tardia do gateway, aprovando ou recusando, não altera nada', async () => {
    const id = await publishedEvent(app, { capacity: '10' });
    const confirmed = await createTicket({ eventId: id, status: 'confirmed' });
    const declined = await createTicket({ eventId: id, status: 'declined' });
    const slowApproved = await createTicket({ eventId: id, cardNumber: CARD.slowApproved });
    const slowDeclined = await createTicket({ eventId: id, cardNumber: CARD.slowDeclined });

    await cancelAs(await app.loginAs('alice'), id);
    assert.equal(await answerGateway(), 2);

    assert.equal(await statusOf(confirmed.id), 'refunded');
    assert.equal(await statusOf(declined.id), 'declined');
    assert.equal(await statusOf(slowApproved.id), 'cancelled');
    assert.equal(await statusOf(slowDeclined.id), 'cancelled');
  });

  test('com o worker ligado, a resposta que vence depois do cancelamento não altera o ingresso', async (t) => {
    setGatewayDelay(t, 500);
    const id = await publishedEvent(app, { capacity: '5' });
    const other = await publishedEvent(app);
    const approved = await createTicket({ eventId: id, cardNumber: CARD.approved });
    const declined = await createTicket({ eventId: id, cardNumber: CARD.declined });
    const witness = await createTicket({ eventId: other });
    assert.deepEqual(await cancelEvent(id), { ok: true });

    await withGatewayWorker(async () => {
      // A testemunha, comprada por último, mostra que o worker já entregou as anteriores.
      await waitForStatus(witness.id, 'confirmed');
      const { rows } = await query('SELECT count(*)::int AS n FROM gateway_charges WHERE delivered_at IS NULL');
      assert.equal(rows[0].n, 0);
    });
    assert.equal(await statusOf(approved.id), 'cancelled');
    assert.equal(await statusOf(declined.id), 'cancelled');
  });

  test('"Meus ingressos" mostra estornado e cancelado', async () => {
    const id = await publishedEvent(app, { capacity: '5' });
    const userId = await userIdOf('carla');
    const confirmed = await createTicket({ eventId: id, userId, status: 'confirmed' });
    const pending = await createTicket({ eventId: id, userId });
    await cancelAs(await app.loginAs('alice'), id);

    const page = (await (await app.loginAs('carla')).get('/meus-ingressos')).text;
    for (const [ticket, label] of [
      [confirmed, 'estornado'],
      [pending, 'cancelado'],
    ] as const) {
      const article = page.split(`data-ticket-id="${ticket.id}"`)[1]?.split('</article>')[0] ?? '';
      assert.ok(article.includes(`<span data-field="status">${label}</span>`), label);
    }
  });
});

describe('vitrine e API depois de cancelar', () => {
  test('o evento some, não vende, não tem vagas e os ingressos são consultáveis', async () => {
    const id = await publishedEvent(app, { capacity: '5' });
    const bought = await partnerPurchase(app, id);
    await answerGateway(bought.ticketId);
    const waiting = await partnerPurchase(app, id, CARD.slowApproved);
    assert.ok(await partnerEvent(app, id));

    await cancelAs(await app.loginAs('alice'), id);
    const initial = await snapshot();

    assert.ok(!(await app.web().get('/')).text.includes(id));
    assert.equal(await partnerEvent(app, id), undefined);
    assert.ok(!(await listOnSaleWithSeats()).some((event) => event.id === id));
    assert.deepEqual(answer(await partnerBuy(app, id, { buyerEmail: BUYER, cardNumber: CARD.approved })), {
      status: 404,
      body: { error: 'event_not_available' },
    });
    assert.equal((await buyAs(await app.loginAs('carla'), id)).status, 404);
    assert.equal((await partnerTicket(app, bought.ticketId)).status, 'refunded');
    assert.equal((await partnerTicket(app, waiting.ticketId)).status, 'cancelled');
    assert.equal(await occupiedSeats(pool, id), 0);
    assert.deepEqual(await snapshot(), initial);
  });
});

describe('acesso (R13)', () => {
  test('outro organizador, participante e visitante não cancelam, nem por POST direto', async () => {
    const id = await publishedEvent(app, { name: 'Segredo da Alice' });
    await createTicket({ eventId: id, status: 'confirmed' });
    const initial = await snapshot();

    const bruno = await (await app.loginAs('bruno')).post(cancelPath(id));
    assert.equal(bruno.status, 404);
    assert.ok(!bruno.text.includes('Segredo da Alice'));
    assert.equal((await (await app.loginAs('carla')).post(cancelPath(id))).status, 403);
    const visitor = await app.web().post(cancelPath(id));
    assert.equal(visitor.status, 303);
    assert.equal(visitor.location, '/entrar');
    const alice = await app.loginAs('alice');
    assert.equal((await alice.post(cancelPath('evt_000000000000000000000000'))).status, 404);
    assert.equal((await alice.get(cancelPath(id))).status, 404);

    assert.deepEqual(await snapshot(), initial);
    assert.ok((await app.web().get('/')).text.includes(id));
  });
});
