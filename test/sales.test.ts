import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { query } from '../src/db.ts';
import { getTicket, listOnSaleWithSeats, purchaseTicket } from '../src/domain/sales.ts';
import { createEventAs, eventForm, markCancelled, publishAs } from './event-helpers.ts';
import { useTestApp } from './helpers.ts';
import type { Client } from './helpers.ts';
import { answerGateway, buyAs, CARD, createTicket, publishedEvent, userIdOf } from './ticket-helpers.ts';

const app = useTestApp();

const tickets = async () => (await query('SELECT * FROM tickets ORDER BY created_at, id')).rows;

/** O trecho da vitrine de um evento. */
async function card(client: Client, eventId: string): Promise<string> {
  const page = (await client.get('/')).text;
  const start = page.indexOf(`<article data-event-id="${eventId}">`);
  assert.ok(start >= 0, 'evento fora da vitrine');
  return page.slice(start, page.indexOf('</article>', start));
}

async function signUp(name: string, email: string): Promise<Client> {
  const client = app.web();
  const response = await client.post('/cadastro', { name, email, password: 'segredo1' });
  assert.equal(response.status, 303, response.text);
  return client;
}

describe('compra na vitrine', () => {
  test('nasce pendente, ocupa vaga e responde sem esperar o gateway', async () => {
    const eventId = await publishedEvent(app, { name: 'Sarau', capacity: '2', price: '35,50' });
    const carla = await app.loginAs('carla');
    assert.ok((await card(carla, eventId)).includes(`action="/eventos/${eventId}/comprar"`));

    const started = Date.now();
    const response = await buyAs(carla, eventId);
    assert.ok(Date.now() - started < 1500);
    assert.equal(response.status, 303);
    assert.equal(response.location, '/meus-ingressos');

    const [stored] = await tickets();
    assert.match(stored.id, /^tkt_[0-9a-f]{24}$/);
    assert.match(stored.code, /^[A-HJ-NP-Z2-9]{8}$/);
    assert.equal(stored.user_id, await userIdOf('carla'));
    assert.equal(stored.buyer_email, 'carla@catraca.test');
    assert.equal(stored.channel, 'web');
    assert.equal(stored.status, 'pending');
    assert.equal(stored.price_cents, 3550);
    assert.equal(stored.checked_in_at, null);

    const mine = (await carla.get('/meus-ingressos')).text;
    assert.ok(mine.includes(`data-ticket-id="${stored.id}"`));
    assert.ok(mine.includes('Sarau'));
    assert.ok(mine.includes('<span data-field="status">pendente</span>'));
    assert.ok(mine.includes(`<code data-field="code">${stored.code}</code>`));
    assert.ok((await card(carla, eventId)).includes('<span data-field="available">1</span>'));
  });

  test('cartão sem 16 dígitos dá 422 e não cria nada', async () => {
    const eventId = await publishedEvent(app);
    const carla = await app.loginAs('carla');
    const invalid = ['123', '', '4'.repeat(17), '4'.repeat(15), '400000000000000a', '4000 0000 0000 0001', ' 4000000000000001'];
    for (const cardNumber of invalid) {
      const response = await buyAs(carla, eventId, cardNumber);
      assert.equal(response.status, 422, JSON.stringify(cardNumber));
      assert.ok(response.text.includes('Número do cartão inválido'));
    }
    assert.equal((await carla.post(`/eventos/${eventId}/comprar`)).status, 422);
    assert.equal((await tickets()).length, 0);
    assert.equal((await query('SELECT * FROM gateway_charges')).rows.length, 0);
  });

  test('sem vaga: a vitrine avisa no lugar da compra e o POST direto dá 409', async () => {
    const eventId = await publishedEvent(app, { capacity: '1' });
    const carla = await app.loginAs('carla');
    assert.equal((await buyAs(carla, eventId)).status, 303);

    for (const client of [carla, app.web(), await app.loginAs('alice')]) {
      const shown = await card(client, eventId);
      assert.ok(shown.includes('Ingressos esgotados'));
      assert.ok(!shown.includes('/comprar'));
    }
    const response = await buyAs(carla, eventId);
    assert.equal(response.status, 409);
    assert.ok(response.text.includes('Ingressos esgotados'));
    assert.equal((await tickets()).length, 1);
  });

  test('enquanto pendente ocupa; a recusa devolve a vaga à vitrine', async () => {
    const eventId = await publishedEvent(app, { capacity: '1' });
    const carla = await app.loginAs('carla');
    await buyAs(carla, eventId, CARD.declined);
    assert.ok((await card(carla, eventId)).includes('Ingressos esgotados'));

    await answerGateway();
    assert.ok((await card(carla, eventId)).includes('<span data-field="available">1</span>'));
    assert.ok((await carla.get('/meus-ingressos')).text.includes('<span data-field="status">recusado</span>'));
    assert.equal((await buyAs(carla, eventId)).status, 303);
  });

  test('visitante vai para /entrar, organizador recebe 403 e o visitante vê o link', async () => {
    const eventId = await publishedEvent(app);
    const visitor = app.web();
    const shown = await card(visitor, eventId);
    assert.ok(shown.includes('href="/entrar"'));
    assert.ok(!shown.includes('/comprar'));
    const asVisitor = await buyAs(visitor, eventId);
    assert.equal(asVisitor.status, 303);
    assert.equal(asVisitor.location, '/entrar');
    assert.equal((await visitor.get('/meus-ingressos')).location, '/entrar');

    const alice = await app.loginAs('alice');
    assert.ok(!(await card(alice, eventId)).includes('/comprar'));
    assert.equal((await buyAs(alice, eventId)).status, 403);
    assert.equal((await alice.get('/meus-ingressos')).status, 403);
    assert.equal((await tickets()).length, 0);
  });

  test('rascunho, cancelado e inexistente dão 404 no POST direto', async () => {
    const alice = await app.loginAs('alice');
    const draft = await createEventAs(alice);
    const cancelled = await createEventAs(alice);
    await publishAs(alice, cancelled);
    await markCancelled(cancelled);
    const carla = await app.loginAs('carla');
    for (const id of [draft, cancelled, 'evt_000000000000000000000000', 'evt_%00']) {
      assert.equal((await buyAs(carla, id)).status, 404, id);
    }
    assert.equal((await tickets()).length, 0);
  });
});

describe('Meus ingressos', () => {
  test('cada participante vê só os seus, com códigos distintos e todos os rótulos', async () => {
    const eventId = await publishedEvent(app, { capacity: '10' });
    const userId = await userIdOf('carla');
    const mine = [];
    for (const status of ['pending', 'confirmed', 'declined', 'cancelled', 'refunded'] as const) {
      mine.push(await createTicket({ eventId, userId, status }));
    }
    const partner = await createTicket({ eventId, channel: 'partner', buyerEmail: 'carla@catraca.test' });
    const dora = await signUp('Dora', 'dora@exemplo.com');
    await buyAs(dora, eventId);

    const page = (await (await app.loginAs('carla')).get('/meus-ingressos')).text;
    assert.equal(page.match(/data-ticket-id=/g)!.length, mine.length);
    assert.ok(!page.includes(partner.id));
    for (const ticket of mine) assert.ok(page.includes(ticket.id) && page.includes(ticket.code));
    for (const label of ['pendente', 'confirmado', 'recusado', 'cancelado', 'estornado']) {
      assert.ok(page.includes(`<span data-field="status">${label}</span>`), label);
    }
    const hers = (await dora.get('/meus-ingressos')).text;
    assert.equal(hers.match(/data-ticket-id=/g)!.length, 1);
    for (const ticket of mine) assert.ok(!hers.includes(ticket.code));
    const codes = (await tickets()).map((row) => row.code);
    assert.equal(new Set(codes).size, codes.length);
  });

  test('conta criada pela interface compra, sai, entra e continua vendo o ingresso (CF02)', async () => {
    const eventId = await publishedEvent(app);
    const dora = await signUp('Dora', 'dora@exemplo.com');
    assert.equal((await buyAs(dora, eventId)).status, 303);
    const [stored] = await tickets();
    await dora.post('/sair');
    assert.equal((await dora.get('/meus-ingressos')).location, '/entrar');
    await dora.post('/entrar', { email: 'dora@exemplo.com', password: 'segredo1' });
    assert.ok((await dora.get('/meus-ingressos')).text.includes(stored.code));
  });
});

describe('lotação e preço (R03)', () => {
  test('reduzir abaixo das ocupadas é recusado; aumentar é aceito', async () => {
    const eventId = await publishedEvent(app, { capacity: '3' });
    await createTicket({ eventId, status: 'confirmed' });
    await createTicket({ eventId, status: 'pending' });
    await createTicket({ eventId, status: 'declined' });
    const alice = await app.loginAs('alice');
    const edit = (capacity: string) => alice.post(`/organizador/eventos/${eventId}/editar`, eventForm({ capacity }));

    const refused = await edit('1');
    assert.equal(refused.status, 422);
    assert.ok(refused.text.includes('A lotação não pode ficar menor que as vagas ocupadas'));
    assert.equal((await edit('2')).status, 303);
    assert.equal((await listOnSaleWithSeats())[0]!.availableSeats, 0);
    assert.equal((await edit('5')).status, 303);
    assert.equal((await listOnSaleWithSeats())[0]!.availableSeats, 3);
  });

  test('cada ingresso guarda o preço vigente na sua compra', async () => {
    const eventId = await publishedEvent(app, { price: '100,00' });
    const first = await createTicket({ eventId });
    const alice = await app.loginAs('alice');
    assert.equal((await alice.post(`/organizador/eventos/${eventId}/editar`, eventForm({ price: '150,00' }))).status, 303);
    const second = await createTicket({ eventId });
    assert.equal((await getTicket(first.id))!.priceCents, 10000);
    assert.equal(second.priceCents, 15000);
  });
});

describe('serviço de compra', () => {
  const input = (eventId: string) => ({ eventId, buyerEmail: 'p@exemplo.com', cardNumber: CARD.approved, channel: 'partner' as const });

  test('compra de parceiro não tem conta; os erros são os do contrato', async () => {
    const eventId = await publishedEvent(app, { capacity: '1' });
    const bought = await purchaseTicket(input(eventId));
    assert.ok(bought.ok);
    assert.equal(bought.ticket.userId, null);
    assert.deepEqual(await getTicket(bought.ticket.id), bought.ticket);
    assert.deepEqual(await purchaseTicket(input(eventId)), { ok: false, error: 'sold_out' });
    assert.deepEqual(await purchaseTicket(input('evt_nada')), { ok: false, error: 'event_not_available' });
    assert.deepEqual(await purchaseTicket({ ...input(eventId), cardNumber: '1' }), { ok: false, error: 'invalid_card' });
    for (const id of ['tkt_nada', 'tkt_\0']) assert.equal(await getTicket(id), null);
  });

  test('colisão de código gera outro; sem código livre nada é gravado', async () => {
    const eventId = await publishedEvent(app, { capacity: '5' });
    const sequence = (...codes: string[]) => () => codes.shift() ?? 'AAAAAAAA';
    await purchaseTicket(input(eventId), sequence('AAAAAAAA'));
    const second = await purchaseTicket(input(eventId), sequence('AAAAAAAA', 'BBBBBBBB'));
    assert.ok(second.ok);
    assert.equal(second.ticket.code, 'BBBBBBBB');
    await assert.rejects(purchaseTicket(input(eventId), () => 'AAAAAAAA'), /código de ingresso único/);
    assert.equal((await tickets()).length, 2);
  });

  test('a listagem à venda traz as vagas de cada evento', async () => {
    const full = await publishedEvent(app, { capacity: '1' });
    const empty = await publishedEvent(app, { capacity: '7' });
    const gone = await publishedEvent(app);
    await createTicket({ eventId: full });
    await markCancelled(gone);
    const seats = new Map((await listOnSaleWithSeats()).map((event) => [event.id, event.availableSeats]));
    assert.deepEqual(seats, new Map([[full, 0], [empty, 7]]));
  });
});
