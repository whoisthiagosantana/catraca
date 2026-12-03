// R10 e R13: mensagens do check-in e sua precedência, marcação única e acesso só do dono.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { query, withTx } from '../src/db.ts';
import { checkIn } from '../src/domain/checkin.ts';
import { lockEvent } from '../src/domain/events.ts';
import { partnerPurchase, partnerTicket } from './api-helpers.ts';
import {
  checkedInAt,
  checkinMessage,
  countCheckins,
  managePath,
  postCheckin,
} from './checkin-helpers.ts';
import { createEventAs, markCancelled } from './event-helpers.ts';
import { useTestApp } from './helpers.ts';
import { answerGateway, CARD, createTicket, publishedEvent } from './ticket-helpers.ts';

const app = useTestApp();

const INVALID = 'Ingresso inválido para este evento';
const CANCELLED = 'Evento cancelado';
const NOT_CONFIRMED = 'Ingresso não confirmado';
const USED = 'Ingresso já utilizado';
const ALLOWED = 'Entrada liberada';

const event = (capacity = 10) => publishedEvent(app, { capacity: String(capacity) });

describe('mensagens do check-in', () => {
  test('confirmado entra uma vez; repetir não muda o horário gravado', async () => {
    const id = await event();
    const ticket = await createTicket({ eventId: id, status: 'confirmed' });
    const alice = await app.loginAs('alice');

    assert.equal(await checkinMessage(alice, id, ticket.code), ALLOWED);
    const first = await checkedInAt(ticket.id);
    assert.ok(first);
    assert.equal(await checkinMessage(alice, id, ticket.code), USED);
    assert.equal(await checkinMessage(alice, id, `  ${ticket.code.toLowerCase()}  `), USED);
    assert.deepEqual(await checkedInAt(ticket.id), first);
  });

  test('o código é aparado e não diferencia maiúsculas', async () => {
    const id = await event();
    const ticket = await createTicket({ eventId: id, status: 'confirmed' });
    const alice = await app.loginAs('alice');
    assert.equal(await checkinMessage(alice, id, ` \t${ticket.code.toLowerCase()} `), ALLOWED);
  });

  test('pendente, recusado, cancelado e estornado não estão confirmados', async () => {
    const id = await event();
    const alice = await app.loginAs('alice');
    for (const status of ['pending', 'declined', 'cancelled', 'refunded'] as const) {
      const ticket = await createTicket({ eventId: id, status });
      assert.equal(await checkinMessage(alice, id, ticket.code), NOT_CONFIRMED, status);
    }
    assert.equal(await countCheckins(), 0);
  });

  test('inexistente, vazio e de outro evento (do mesmo e de outro organizador) são inválidos', async () => {
    const id = await event();
    const sameOwner = await event();
    const otherOwner = await publishedEvent(app, {}, 'bruno');
    const codes = ['ZZZZZZZZ', '', '   ', 'a\0b'];
    for (const eventId of [sameOwner, otherOwner]) {
      codes.push((await createTicket({ eventId, status: 'confirmed' })).code);
    }
    const alice = await app.loginAs('alice');
    for (const code of codes) assert.equal(await checkinMessage(alice, id, code), INVALID, JSON.stringify(code));
    assert.equal(await countCheckins(), 0);
  });

  test('POST sem o campo é um código inválido', async () => {
    const id = await event();
    const alice = await app.loginAs('alice');
    const response = await alice.post(`${managePath(id)}/checkin`);
    assert.equal(response.status, 200);
    assert.ok(response.text.includes(`<p data-testid="checkin-result">${INVALID}</p>`));
  });

  test('o resultado só aparece depois de um check-in', async () => {
    const id = await event();
    const alice = await app.loginAs('alice');
    const page = await alice.get(managePath(id));
    assert.ok(page.text.includes(`action="${managePath(id)}/checkin"`));
    assert.ok(!page.text.includes('checkin-result'));
  });

  test('rascunho tem o campo e aplica a lista', async () => {
    const alice = await app.loginAs('alice');
    const draft = await createEventAs(alice);
    const other = await createTicket({ eventId: await event(), status: 'confirmed' });
    assert.ok((await alice.get(managePath(draft))).text.includes('name="code"'));
    assert.equal(await checkinMessage(alice, draft, other.code), INVALID);
  });

  test('evento cancelado: o campo continua e vale a precedência de R10', async () => {
    const id = await event();
    const tickets = [
      await createTicket({ eventId: id, status: 'confirmed' }),
      await createTicket({ eventId: id, status: 'confirmed', checkedIn: true }),
      await createTicket({ eventId: id, status: 'pending' }),
      await createTicket({ eventId: id, status: 'refunded' }),
    ];
    const elsewhere = await createTicket({ eventId: await event(), status: 'confirmed' });
    await markCancelled(id);
    const alice = await app.loginAs('alice');

    assert.ok((await alice.get(managePath(id))).text.includes('name="code"'));
    for (const ticket of tickets) assert.equal(await checkinMessage(alice, id, ticket.code), CANCELLED, ticket.status);
    assert.equal(await checkinMessage(alice, id, elsewhere.code), INVALID);
    assert.equal(await checkinMessage(alice, id, 'ZZZZZZZZ'), INVALID);
    assert.equal(await countCheckins(), 1);
  });

  test('não confirmado vem antes de já utilizado', async () => {
    const id = await event();
    const ticket = await createTicket({ eventId: id, status: 'refunded', checkedIn: true });
    const alice = await app.loginAs('alice');
    assert.equal(await checkinMessage(alice, id, ticket.code), NOT_CONFIRMED);
  });

  test('ingresso da API entra, e a consulta da API passa a mostrar o check-in', async () => {
    const id = await event();
    const purchase = await partnerPurchase(app, id, CARD.approved);
    const alice = await app.loginAs('alice');
    assert.equal(await checkinMessage(alice, id, purchase.code), NOT_CONFIRMED);
    await answerGateway(purchase.ticketId);
    assert.equal(await checkinMessage(alice, id, purchase.code), ALLOWED);
    const ticket = await partnerTicket(app, purchase.ticketId);
    assert.equal(ticket.checkedIn, true);
    assert.equal(ticket.status, 'confirmed');
  });
});

describe('check-in sob concorrência', () => {
  test('20 envios simultâneos do mesmo código liberam exatamente uma entrada', async () => {
    const id = await event();
    const alice = await app.loginAs('alice');
    for (let round = 1; round <= 3; round++) {
      const ticket = await createTicket({ eventId: id, status: 'confirmed' });
      const messages = await Promise.all(Array.from({ length: 20 }, () => checkinMessage(alice, id, ticket.code)));
      assert.deepEqual(messages.sort(), [ALLOWED, ...Array(19).fill(USED)].sort(), `rodada ${round}`);
    }
    assert.equal(await countCheckins(), 3);
  });

  test('o check-in espera a trava do evento e enxerga o cancelamento gravado sob ela', async () => {
    const id = await event();
    const ticket = await createTicket({ eventId: id, status: 'confirmed' });
    let running!: ReturnType<typeof checkIn>;
    await withTx(async (client) => {
      await lockEvent(client, id);
      let settled = false;
      running = checkIn(id, ticket.code).finally(() => {
        settled = true;
      });
      running.catch(() => {});
      const deadline = Date.now() + 5000;
      while (!settled && Date.now() < deadline) {
        const waiting = await query(
          `SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        if (waiting.rows.length > 0) break;
        await sleep(10);
      }
      await client.query('UPDATE events SET cancelled_at = now() WHERE id = $1', [id]);
    });
    assert.equal(await running, 'cancelled');
    assert.equal(await checkedInAt(ticket.id), null);
  });
});

describe('acesso ao check-in e ao painel (R13)', () => {
  test('outro organizador 404, participante 403, visitante 303: sem dados e sem gravar', async () => {
    const id = await publishedEvent(app, { name: 'Evento Reservado da Alice' });
    const ticket = await createTicket({ eventId: id, status: 'confirmed' });
    const cases = [
      { who: 'bruno', client: await app.loginAs('bruno'), status: 404 },
      { who: 'carla', client: await app.loginAs('carla'), status: 403 },
      { who: 'visitante', client: app.web(), status: 303 },
    ];
    for (const { who, client, status } of cases) {
      for (const response of [await client.get(managePath(id)), await postCheckin(client, id, ticket.code)]) {
        assert.equal(response.status, status, who);
        if (status === 303) assert.equal(response.location, '/entrar');
        assert.doesNotMatch(response.text, /Evento Reservado|data-metric|checkin-result|Entrada liberada/, who);
      }
    }
    assert.equal(await checkedInAt(ticket.id), null);
  });

  test('o dono do evento de outro não faz check-in do ingresso alheio pelo próprio evento', async () => {
    const ofAlice = await createTicket({ eventId: await event(), status: 'confirmed' });
    const ofBruno = await publishedEvent(app, {}, 'bruno');
    const bruno = await app.loginAs('bruno');
    assert.equal(await checkinMessage(bruno, ofBruno, ofAlice.code), INVALID);
    assert.equal(await checkedInAt(ofAlice.id), null);
  });
});
