// API de parceiros: chave, formato exato das respostas, validação e ordem dos erros.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { config } from '../src/config.ts';
import { pool, query } from '../src/db.ts';
import { MAX_EMAIL } from '../src/domain/limits.ts';
import {
  answer,
  BUYER,
  partnerBuy,
  partnerEvents,
  partnerPurchase,
  partnerRequest,
  partnerTicket,
  purchasePath,
} from './api-helpers.ts';
import { createEventAs, markCancelled, publishAs } from './event-helpers.ts';
import { useTestApp } from './helpers.ts';
import type { RequestOptions } from './helpers.ts';
import { CARD, countOccupying, createTicket, publishedEvent } from './ticket-helpers.ts';

const app = useTestApp();

const UNAUTHORIZED = { status: 401, body: { error: 'unauthorized' } };
const INVALID = { status: 422, body: { error: 'invalid_request' } };
const NOT_AVAILABLE = { status: 404, body: { error: 'event_not_available' } };
const SOLD_OUT = { status: 409, body: { error: 'sold_out' } };
const NO_TICKET = { status: 404, body: { error: 'ticket_not_found' } };

const VALID = { buyerEmail: BUYER, cardNumber: CARD.approved };

async function ticketCount(): Promise<number> {
  return (await query<{ n: number }>('SELECT count(*)::int AS n FROM tickets')).rows[0]!.n;
}

describe('chave de parceiro', () => {
  const requests: [string, RequestOptions][] = [
    ['/api/partner/events', {}],
    [purchasePath('evt_x'), { method: 'POST', json: VALID }],
    [purchasePath('evt_x'), { method: 'POST', body: '{quebrado', headers: { 'content-type': 'application/json' } }],
    [purchasePath('evt_x'), { method: 'POST', json: { buyerEmail: 'a'.repeat(200_000) } }],
    ['/api/partner/tickets/tkt_x', {}],
    ['/api/partner/inexistente', {}],
  ];

  test('sem chave ou com chave errada, 401 em todas as rotas, antes de olhar o corpo', async () => {
    const wrong = ['', 'errada', config.partnerApiKey.slice(0, -1), `${config.partnerApiKey}x`];
    for (const [path, options] of requests) {
      assert.deepEqual(answer(await app.api().request(path, options)), UNAUTHORIZED, `${path} sem chave`);
      for (const key of wrong) {
        const response = await app.api().request(path, { ...options, headers: { ...options.headers, 'x-api-key': key } });
        assert.deepEqual(answer(response), UNAUTHORIZED, `${path} com "${key}"`);
      }
    }
    assert.equal(await ticketCount(), 0);
  });

  test('sem a chave, uma compra que seria aceita não cria ingresso', async () => {
    const id = await publishedEvent(app);
    const response = await app.api().request(purchasePath(id), { method: 'POST', json: VALID });
    assert.deepEqual(answer(response), UNAUTHORIZED);
    assert.equal(await ticketCount(), 0);
  });

  test('rota desconhecida com a chave certa é 404 not_found', async () => {
    for (const path of ['/api/partner/inexistente', '/api/partner', '/outra']) {
      assert.deepEqual(answer(await partnerRequest(app, path)), { status: 404, body: { error: 'not_found' } }, path);
    }
  });
});

describe('listagem', () => {
  test('só publicados e não cancelados, com exatamente os campos do contrato', async () => {
    const alice = await app.loginAs('alice');
    await createEventAs(alice, { name: 'Rascunho' });
    const cancelled = await createEventAs(alice, { name: 'Cancelado' });
    await publishAs(alice, cancelled);
    await markCancelled(cancelled);
    const id = await createEventAs(alice, {
      name: 'Meetup "TypeScript" & café',
      startsAt: '2099-03-10T22:30',
      capacity: '7',
      price: '49,90',
    });
    assert.deepEqual(await partnerEvents(app), []);

    await publishAs(alice, id);
    const response = await partnerRequest(app, '/api/partner/events');
    assert.match(response.headers.get('content-type')!, /^application\/json/);
    assert.deepEqual(answer(response), {
      status: 200,
      body: [
        {
          id,
          name: 'Meetup "TypeScript" & café',
          startsAt: '2099-03-10T22:30:00-03:00',
          priceCents: 4990,
          availableSeats: 7,
        },
      ],
    });
  });

  test('vagas descontam pendentes e confirmados dos dois canais, não os demais', async () => {
    const id = await publishedEvent(app, { capacity: '10' });
    await createTicket({ eventId: id });
    await createTicket({ eventId: id, status: 'confirmed', channel: 'partner' });
    await createTicket({ eventId: id, status: 'declined' });
    await createTicket({ eventId: id, status: 'cancelled' });
    await createTicket({ eventId: id, status: 'refunded' });
    assert.equal((await partnerEvents(app))[0]!.availableSeats, 8);
  });
});

describe('compra', () => {
  test('202 com ticketId, code e pending, sem esperar o gateway, sem conta', async () => {
    const id = await publishedEvent(app, { price: '35,00' });
    const startedAt = Date.now();
    const response = await partnerBuy(app, id, { ...VALID, cardNumber: CARD.slowApproved });
    assert.ok(Date.now() - startedAt < 1500);
    assert.equal(response.status, 202, response.text);
    const body = response.json();
    assert.deepEqual(Object.keys(body).sort(), ['code', 'status', 'ticketId']);
    assert.equal(body.status, 'pending');
    const { rows } = await query(
      `SELECT event_id, user_id, buyer_email, code, channel, price_cents, status FROM tickets WHERE id = $1`,
      [body.ticketId],
    );
    assert.deepEqual(rows, [
      {
        event_id: id,
        user_id: null,
        buyer_email: BUYER,
        code: body.code,
        channel: 'partner',
        price_cents: 3500,
        status: 'pending',
      },
    ]);
  });

  test('o corpo JSON vale mesmo sem o content-type de JSON', async () => {
    const id = await publishedEvent(app);
    const response = await partnerRequest(app, purchasePath(id), { method: 'POST', body: JSON.stringify(VALID) });
    assert.equal(response.status, 202, response.text);
  });

  const json = (value: unknown): RequestOptions => ({ json: value });
  const raw = (body: string, headers: Record<string, string> = {}): RequestOptions => ({
    body,
    headers: { 'content-type': 'application/json', ...headers },
  });
  const invalidBodies: Record<string, RequestOptions> = {
    'sem corpo': {},
    'corpo vazio': raw(''),
    'JSON quebrado': raw('{"buyerEmail":'),
    'corpo null': raw('null'),
    'corpo texto': raw('"ana@exemplo.com"'),
    'corpo lista': json([VALID]),
    'objeto vazio': json({}),
    formulário: { form: VALID },
    'sem buyerEmail': json({ cardNumber: CARD.approved }),
    'sem cardNumber': json({ buyerEmail: BUYER }),
    'e-mail null': json({ ...VALID, buyerEmail: null }),
    'e-mail em lista': json({ ...VALID, buyerEmail: [BUYER] }),
    'e-mail sem domínio': json({ ...VALID, buyerEmail: 'ana@' }),
    'e-mail sem ponto no domínio': json({ ...VALID, buyerEmail: 'ana@exemplo' }),
    'e-mail com espaço': json({ ...VALID, buyerEmail: 'ana maria@exemplo.com' }),
    'e-mail com quebra de linha no fim': json({ ...VALID, buyerEmail: `${BUYER}\n` }),
    'e-mail com byte nulo': json({ ...VALID, buyerEmail: 'ana\0@exemplo.com' }),
    'e-mail longo demais': json({ ...VALID, buyerEmail: `${'a'.repeat(MAX_EMAIL)}@exemplo.com` }),
    'e-mail gigante, além do limite do corpo': json({ ...VALID, buyerEmail: `${'a'.repeat(500_000)}@exemplo.com` }),
    'cartão curto': json({ ...VALID, cardNumber: '123' }),
    'cartão com 17 dígitos': json({ ...VALID, cardNumber: `${CARD.approved}1` }),
    'cartão com espaços': json({ ...VALID, cardNumber: '4000 0000 0000 0001' }),
    'cartão numérico': raw(`{"buyerEmail":"${BUYER}","cardNumber":4000000000000001}`),
    'charset não suportado': raw(JSON.stringify(VALID), { 'content-type': 'application/json; charset=latin1' }),
    'codificação não suportada': raw(JSON.stringify(VALID), { 'content-encoding': 'compress' }),
    'gzip corrompido': raw(JSON.stringify(VALID), { 'content-encoding': 'gzip' }),
  };

  test('corpo inválido é 422 invalid_request, exista o evento ou não, esteja lotado ou não', async () => {
    const open = await publishedEvent(app);
    const full = await publishedEvent(app, { capacity: '1' });
    await createTicket({ eventId: full });
    for (const [name, options] of Object.entries(invalidBodies)) {
      for (const id of [open, full, 'evt_inexistente']) {
        const response = await partnerRequest(app, purchasePath(id), { ...options, method: 'POST' });
        assert.deepEqual(answer(response), INVALID, `${name} em ${id}`);
      }
    }
    assert.equal(await ticketCount(), 1);
  });

  test('gzip válido continua aceito', async () => {
    const id = await publishedEvent(app);
    const response = await fetch(new URL(purchasePath(id), app.api().baseUrl), {
      method: 'POST',
      headers: { 'x-api-key': config.partnerApiKey, 'content-encoding': 'gzip' },
      body: gzipSync(JSON.stringify(VALID)),
    });
    assert.equal(response.status, 202, await response.text());
  });

  test('evento inexistente, rascunho, cancelado ou com id impossível é 404 event_not_available', async () => {
    const alice = await app.loginAs('alice');
    const draft = await createEventAs(alice);
    const cancelled = await publishedEvent(app);
    await markCancelled(cancelled);
    for (const id of ['evt_inexistente', draft, cancelled, 'evt_%00', '%00', `evt_${'a'.repeat(5000)}`]) {
      assert.deepEqual(answer(await partnerBuy(app, id)), NOT_AVAILABLE, id.slice(0, 40));
    }
    assert.equal(await ticketCount(), 0);
  });

  test('evento lotado é 409 sold_out', async () => {
    const id = await publishedEvent(app, { capacity: '1' });
    await partnerPurchase(app, id);
    assert.deepEqual(answer(await partnerBuy(app, id)), SOLD_OUT);
    assert.equal(await countOccupying(id), 1);
  });
});

describe('consulta de ingresso', () => {
  test('os cinco campos, para os dois canais, e checkedIn segue o check-in', async () => {
    const id = await publishedEvent(app);
    const web = await createTicket({ eventId: id, status: 'confirmed', checkedIn: true });
    const bought = await partnerPurchase(app, id);
    assert.deepEqual(await partnerTicket(app, bought.ticketId), { ...bought, eventId: id, checkedIn: false });
    assert.deepEqual(await partnerTicket(app, web.id), {
      ticketId: web.id,
      code: web.code,
      eventId: id,
      status: 'confirmed',
      checkedIn: true,
    });
  });

  test('inexistente ou com id impossível é 404 ticket_not_found', async () => {
    for (const id of ['tkt_inexistente', 'tkt_%00', '%00', `tkt_${'a'.repeat(5000)}`]) {
      assert.deepEqual(answer(await partnerRequest(app, `/api/partner/tickets/${id}`)), NO_TICKET, id.slice(0, 40));
    }
  });
});

describe('erro inesperado', () => {
  test('falha do banco é 500 internal_error, sem detalhes', async (t) => {
    t.mock.method(console, 'error', () => {});
    t.mock.method(pool, 'query', () => Promise.reject(new Error('banco fora do ar')));
    const response = await partnerRequest(app, '/api/partner/events');
    t.mock.restoreAll();
    assert.deepEqual(answer(response), { status: 500, body: { error: 'internal_error' } });
  });
});
