import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { pool, query, withTx } from '../src/db.ts';
import { lockEvent } from '../src/domain/events.ts';
import { decide } from '../src/domain/gateway.ts';
import { deliverDueCharges } from '../src/domain/gateway-worker.ts';
import { occupiedSeats } from '../src/domain/occupancy.ts';
import { useTestApp } from './helpers.ts';
import {
  answerGateway,
  CARD,
  createTicket,
  publishedEvent,
  setGatewayDelay,
  setTicketStatus,
  statusOf,
  waitForStatus,
  withGatewayWorker,
} from './ticket-helpers.ts';

const app = useTestApp();

const table = [
  { card: CARD.approved, approve: true, min: 2000, max: 4500 },
  { card: CARD.declined, approve: false, min: 2000, max: 4500 },
  { card: CARD.slowApproved, approve: true, min: 30_500, max: 39_000 },
  { card: CARD.slowDeclined, approve: false, min: 30_500, max: 39_000 },
  { card: CARD.other, approve: false, min: 2000, max: 4500 },
  { card: '4000000000000000', approve: false, min: 2000, max: 4500 },
];

async function chargeOf(ticketId: string) {
  const result = await query<{ approve: boolean; delayMs: number; delivered: boolean }>(
    `SELECT c.approve, round(extract(epoch FROM c.respond_at - t.created_at) * 1000)::int AS "delayMs",
            c.delivered_at IS NOT NULL AS delivered
       FROM gateway_charges c JOIN tickets t ON t.id = c.ticket_id WHERE c.ticket_id = $1`,
    [ticketId],
  );
  return result.rows[0]!;
}

describe('decisão do gateway', () => {
  test('resultado e prazo seguem o final do cartão, dentro das faixas do PRD, com folga', () => {
    for (const { card, approve, min, max } of table) {
      for (let i = 0; i < 300; i++) {
        const decision = decide(card, {});
        assert.equal(decision.approve, approve, card);
        assert.ok(decision.delayMs >= min && decision.delayMs <= max, `${card}: ${decision.delayMs}`);
      }
    }
  });

  test('o atraso de teste só vale com APP_ENV=test', () => {
    assert.equal(decide(CARD.slowApproved, { APP_ENV: 'test', GATEWAY_TEST_DELAY_MS: '15' }).delayMs, 15);
    assert.equal(decide(CARD.approved, { APP_ENV: 'test', GATEWAY_TEST_DELAY_MS: '0' }).delayMs, 0);
    for (const env of [
      { GATEWAY_TEST_DELAY_MS: '15' },
      { APP_ENV: 'production', GATEWAY_TEST_DELAY_MS: '15' },
      { APP_ENV: 'test' },
      { APP_ENV: 'test', GATEWAY_TEST_DELAY_MS: '' },
      { APP_ENV: 'test', GATEWAY_TEST_DELAY_MS: '-1' },
      { APP_ENV: 'test', GATEWAY_TEST_DELAY_MS: 'logo' },
    ]) {
      assert.ok(decide(CARD.slowApproved, env).delayMs > 30_000, JSON.stringify(env));
    }
  });

  test('a cobrança gravada tem a decisão e o prazo, sem o número do cartão', async () => {
    const eventId = await publishedEvent(app, { capacity: '10' });
    for (const { card, approve, min, max } of table) {
      const ticket = await createTicket({ eventId, cardNumber: card });
      const charge = await chargeOf(ticket.id);
      assert.equal(charge.approve, approve, card);
      assert.ok(charge.delayMs >= min && charge.delayMs <= max, `${card}: ${charge.delayMs}`);
      assert.equal(charge.delivered, false);
    }
    const stored = JSON.stringify([
      (await query('SELECT * FROM tickets')).rows,
      (await query('SELECT * FROM gateway_charges')).rows,
    ]);
    for (const { card } of table) assert.ok(!stored.includes(card), card);
  });
});

describe('entrega das respostas', () => {
  test('no prazo real, o worker confirma um ingresso em até 5 s', async () => {
    const eventId = await publishedEvent(app);
    await withGatewayWorker(async () => {
      const ticket = await createTicket({ eventId });
      await sleep(1000);
      assert.equal(await statusOf(ticket.id), 'pending');
      await waitForStatus(ticket.id, 'confirmed', 4000);
    });
  });

  test('aprovado confirma e mantém a vaga; recusado libera', async (t) => {
    setGatewayDelay(t, 100);
    const eventId = await publishedEvent(app, { capacity: '3' });
    const approved = await createTicket({ eventId, cardNumber: CARD.approved });
    const declined = await createTicket({ eventId, cardNumber: CARD.declined });
    const other = await createTicket({ eventId, cardNumber: CARD.other });
    assert.equal(await occupiedSeats(pool, eventId), 3);

    await withGatewayWorker(async () => {
      await waitForStatus(approved.id, 'confirmed');
      await waitForStatus(declined.id, 'declined');
      await waitForStatus(other.id, 'declined');
    });
    assert.equal(await occupiedSeats(pool, eventId), 1);
    assert.equal((await chargeOf(approved.id)).delivered, true);
  });

  test('antes do prazo nada é entregue; a cobrança guardada é respondida por um worker novo', async (t) => {
    const eventId = await publishedEvent(app);
    const waiting = await createTicket({ eventId, cardNumber: CARD.slowApproved });
    setGatewayDelay(t, 0);
    const due = await createTicket({ eventId });

    assert.equal(await statusOf(due.id), 'pending');
    await withGatewayWorker(() => waitForStatus(due.id, 'confirmed'));
    assert.equal(await statusOf(waiting.id), 'pending');
    assert.equal(await deliverDueCharges(), 0);
  });

  test('resposta tardia não altera ingresso que já saiu de pendente', async () => {
    const eventId = await publishedEvent(app, { capacity: '4' });
    const cases = [
      { card: CARD.approved, status: 'cancelled' },
      { card: CARD.declined, status: 'cancelled' },
      { card: CARD.approved, status: 'refunded' },
      { card: CARD.declined, status: 'confirmed' },
    ] as const;
    const tickets: { id: string; status: string }[] = [];
    for (const { card, status } of cases) {
      const ticket = await createTicket({ eventId, cardNumber: card });
      await setTicketStatus(ticket.id, status);
      tickets.push({ id: ticket.id, status });
    }
    assert.equal(await answerGateway(), cases.length);
    for (const { id, status } of tickets) {
      assert.equal(await statusOf(id), status);
      assert.equal((await chargeOf(id)).delivered, true);
    }
  });

  test('a entrega espera a trava do evento e respeita a mudança feita sob ela', async () => {
    const eventId = await publishedEvent(app);
    const ticket = await createTicket({ eventId });
    let delivery!: Promise<number>;
    await withTx(async (client) => {
      await lockEvent(client, eventId);
      delivery = answerGateway(ticket.id);
      await sleep(300);
      assert.equal(await statusOf(ticket.id), 'pending');
      await client.query(`UPDATE tickets SET status = 'cancelled' WHERE id = $1`, [ticket.id]);
    });
    assert.equal(await delivery, 1);
    assert.equal(await statusOf(ticket.id), 'cancelled');
  });

  test('passadas simultâneas entregam cada resposta uma única vez', async (t) => {
    setGatewayDelay(t, 0);
    const eventId = await publishedEvent(app, { capacity: '10' });
    for (let i = 0; i < 8; i++) await createTicket({ eventId });
    const delivered = await Promise.all([deliverDueCharges(), deliverDueCharges(), deliverDueCharges()]);
    assert.equal(delivered.reduce((sum, n) => sum + n, 0), 8);
    const { rows } = await query(`SELECT count(*)::int AS n FROM tickets WHERE status = 'confirmed'`);
    assert.equal(rows[0].n, 8);
  });
});
