// Cancelamento concorrendo com compras e com entregas do gateway (R11, R07): em evento cancelado
// não sobra ingresso pendente nem confirmado.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { query, withTx } from '../src/db.ts';
import { cancelEvent } from '../src/domain/cancel.ts';
import { lockEvent } from '../src/domain/events.ts';
import { deliverDueCharges } from '../src/domain/gateway-worker.ts';
import { purchaseTicket } from '../src/domain/sales.ts';
import { answer, partnerBuy } from './api-helpers.ts';
import { useTestApp } from './helpers.ts';
import {
  answerGateway,
  CARD,
  countOccupying,
  createTicket,
  publishedEvent,
  setGatewayDelay,
  withGatewayWorker,
} from './ticket-helpers.ts';

const app = useTestApp();

const BUYERS = 30;

const purchase = (eventId: string) =>
  purchaseTicket({ eventId, buyerEmail: 'rajada@exemplo.com', cardNumber: CARD.approved, channel: 'partner' });

async function statusCounts(eventId: string): Promise<Record<string, number>> {
  const result = await query<{ status: string; n: number }>(
    'SELECT status, count(*)::int AS n FROM tickets WHERE event_id = $1 GROUP BY status',
    [eventId],
  );
  return Object.fromEntries(result.rows.map((row) => [row.status, row.n]));
}

async function waitForLockWaiter(): Promise<void> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const waiting = await query(
      `SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if (waiting.rows.length > 0) return;
    await sleep(10);
  }
  assert.fail('ninguém esperou a trava');
}

describe('cancelamento sob concorrência', () => {
  test('espera quem detém a trava do evento e alcança o ingresso gravado sob ela', async () => {
    const id = await publishedEvent(app);
    let cancelling!: ReturnType<typeof cancelEvent>;
    await withTx(async (client) => {
      await lockEvent(client, id);
      cancelling = cancelEvent(id);
      await waitForLockWaiter();
      await client.query(
        `INSERT INTO tickets (id, event_id, buyer_email, code, channel, price_cents, status)
         VALUES ('tkt_travado', $1, 'outro@exemplo.com', 'TRAVADO2', 'partner', 100, 'pending')`,
        [id],
      );
    });
    assert.deepEqual(await cancelling, { ok: true });
    assert.deepEqual(await statusCounts(id), { cancelled: 1 });
  });

  test('três eventos com 30 compras pela API e o cancelamento no meio', async (t) => {
    setGatewayDelay(t, 20);
    const alice = await app.loginAs('alice');
    await withGatewayWorker(async () => {
      for (let round = 1; round <= 3; round++) {
        const id = await publishedEvent(app, { capacity: '100' });
        const buy = () => Array.from({ length: BUYERS / 2 }, () => partnerBuy(app, id));
        const before = buy();
        // Só dispara o cancelamento com a rajada em andamento.
        await Promise.race(before);
        const cancelling = alice.post(`/organizador/eventos/${id}/cancelar`);
        const responses = await Promise.all([...before, ...buy()]);
        assert.equal((await cancelling).status, 303);

        for (const response of responses) {
          if (response.status !== 202) {
            assert.deepEqual(answer(response), { status: 404, body: { error: 'event_not_available' } });
          }
        }
        const accepted = responses.filter((response) => response.status === 202).length;
        await answerGateway();
        assert.equal(await countOccupying(id), 0, `rodada ${round}`);
        const counts = await statusCounts(id);
        assert.equal((counts.cancelled ?? 0) + (counts.refunded ?? 0), accepted, `rodada ${round}`);
        assert.equal((await partnerBuy(app, id)).status, 404, `rodada ${round}`);
      }
    });
  });

  test('compras diretas no domínio disputando a trava com o cancelamento', async () => {
    for (let round = 1; round <= 10; round++) {
      const id = await publishedEvent(app, { capacity: '100' });
      const buyers = (count: number) => Array.from({ length: count }, () => purchase(id));
      const before = buyers(3);
      const cancelling = cancelEvent(id);
      const results = await Promise.all([...before, ...buyers(9)]);
      assert.deepEqual(await cancelling, { ok: true });
      const accepted = results.filter((result) => result.ok).length;
      assert.ok(results.every((result) => result.ok || result.error === 'event_not_available'));
      assert.deepEqual(await statusCounts(id), accepted ? { cancelled: accepted } : {}, `rodada ${round}`);
    }
  });

  test('entregas do gateway concorrendo com o cancelamento não deixam pendente nem confirmado', async () => {
    for (let round = 1; round <= 5; round++) {
      const id = await publishedEvent(app, { capacity: '20' });
      for (let i = 0; i < 6; i++) {
        await createTicket({ eventId: id, cardNumber: i % 3 === 0 ? CARD.declined : CARD.approved });
      }
      await query('UPDATE gateway_charges SET respond_at = now() WHERE delivered_at IS NULL');

      const delivering = deliverDueCharges();
      await sleep(round);
      assert.deepEqual(await cancelEvent(id), { ok: true });
      await delivering;

      const counts = await statusCounts(id);
      assert.equal(await countOccupying(id), 0, `rodada ${round}`);
      // Aprovado: estornado (entregue antes) ou cancelado; recusado: recusado (antes) ou cancelado.
      assert.ok((counts.refunded ?? 0) <= 4, JSON.stringify(counts));
      assert.ok((counts.declined ?? 0) <= 2, JSON.stringify(counts));
      assert.equal(Object.values(counts).reduce((sum, n) => sum + n, 0), 6);
    }
  });
});
