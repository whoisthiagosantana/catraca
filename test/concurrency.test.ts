// R07 sob concorrência: compras e redução de lotação serializadas pela trava do evento.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { PoolClient } from 'pg';
import { query, withTx } from '../src/db.ts';
import { lockEvent, updateEvent } from '../src/domain/events.ts';
import type { EventInput } from '../src/domain/events.ts';
import { purchaseTicket } from '../src/domain/sales.ts';
import { createEventAs, eventForm, publishAs } from './event-helpers.ts';
import { useTestApp } from './helpers.ts';
import { buyAs, CARD, countOccupying, publishedEvent, setTicketStatus, createTicket } from './ticket-helpers.ts';

const app = useTestApp();

const CAPACITY = 5;
const BUYERS = 30;
const LOWERED = 'A lotação não pode ficar menor que as vagas ocupadas';

const purchase = (eventId: string) =>
  purchaseTicket({ eventId, buyerEmail: 'rajada@exemplo.com', cardNumber: CARD.approved, channel: 'partner' });

async function newEvents(count: number, capacity: number): Promise<string[]> {
  const alice = await app.loginAs('alice');
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const id = await createEventAs(alice, { capacity: String(capacity) });
    await publishAs(alice, id);
    ids.push(id);
  }
  return ids;
}

const edit = (eventId: string, capacity: number) =>
  updateEvent(eventId, eventForm({ capacity: String(capacity) }) as unknown as EventInput);

/**
 * Segura a trava do evento, dispara `contender`, espera ele parar na trava (ou terminar, se não
 * a respeitar), faz `change` e libera. Devolve o resultado de `contender`.
 */
async function whileEventLocked<T>(
  eventId: string,
  contender: () => Promise<T>,
  change: (client: PoolClient) => Promise<unknown>,
): Promise<T> {
  let running!: Promise<T>;
  await withTx(async (client) => {
    await lockEvent(client, eventId);
    let settled = false;
    running = contender().finally(() => {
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
    await change(client);
  });
  return running;
}

const takeSeat = (eventId: string) => (client: PoolClient) =>
  client.query(
    `INSERT INTO tickets (id, event_id, buyer_email, code, channel, price_cents, status)
     VALUES ('tkt_travado', $1, 'outro@exemplo.com', 'TRAVADO2', 'partner', 100, 'pending')`,
    [eventId],
  );

describe('trava do evento', () => {
  test('a compra espera quem detém a trava e conta o que ele gravou', async () => {
    const id = await publishedEvent(app, { capacity: '1' });
    const result = await whileEventLocked(id, () => purchase(id), takeSeat(id));
    assert.deepEqual(result, { ok: false, error: 'sold_out' });
    assert.equal(await countOccupying(id), 1);
  });

  test('a redução de lotação espera a compra em curso e é recusada', async () => {
    const id = await publishedEvent(app, { capacity: '2' });
    await createTicket({ eventId: id });
    const result = await whileEventLocked(id, () => edit(id, 1), takeSeat(id));
    assert.ok(!result.ok && result.error === 'invalid' && result.message === LOWERED, JSON.stringify(result));
  });
});

describe('rajadas simultâneas', () => {
  test('cinco rodadas em três eventos novos: exatamente a lotação é vendida em cada um', async () => {
    for (let round = 1; round <= 5; round++) {
      const ids = await newEvents(3, CAPACITY);
      const results = await Promise.all(
        ids.map((id) => Promise.all(Array.from({ length: BUYERS }, () => purchase(id)))),
      );
      for (const [index, id] of ids.entries()) {
        const errors = results[index]!.flatMap((result) => (result.ok ? [] : [result.error]));
        assert.equal(BUYERS - errors.length, CAPACITY, `rodada ${round}: vendas aceitas`);
        assert.ok(errors.every((error) => error === 'sold_out'), `rodada ${round}: ${errors.join()}`);
        assert.equal(await countOccupying(id), CAPACITY, `rodada ${round}: ocupadas no banco`);
      }
    }
  });

  test('três rodadas de 30 POST simultâneos na vitrine: 5 com 303 e 25 com 409', async () => {
    const carla = await app.loginAs('carla');
    for (let round = 1; round <= 3; round++) {
      const [id] = await newEvents(1, CAPACITY);
      const responses = await Promise.all(Array.from({ length: BUYERS }, () => buyAs(carla, id!)));
      const statuses = responses.map((response) => response.status).sort();
      assert.deepEqual(
        statuses,
        [...Array(CAPACITY).fill(303), ...Array(BUYERS - CAPACITY).fill(409)],
        `rodada ${round}`,
      );
      for (const response of responses.filter((r) => r.status === 409)) {
        assert.ok(response.text.includes('Ingressos esgotados'));
      }
      assert.equal(await countOccupying(id!), CAPACITY, `rodada ${round}`);
    }
  });

  test('redução de lotação concorrendo com compras nunca deixa ocupadas acima da lotação', async () => {
    for (let round = 1; round <= 10; round++) {
      const [id] = await newEvents(1, 10);
      const buyers = (count: number) => Array.from({ length: count }, () => purchase(id!));
      const before = buyers(3);
      const lowering = edit(id!, 3);
      const after = buyers(9);
      const [edited] = await Promise.all([lowering, ...before, ...after]);

      const { rows } = await query<{ capacity: number }>('SELECT capacity FROM events WHERE id = $1', [id]);
      const capacity = rows[0]!.capacity;
      assert.equal(capacity, edited.ok ? 3 : 10, `rodada ${round}`);
      assert.ok((await countOccupying(id!)) <= capacity, `rodada ${round}: ocupadas acima de ${capacity}`);
    }
  });

  test('vaga liberada por recusa volta a ser disputada por um só', async () => {
    const id = await publishedEvent(app, { capacity: '1' });
    const first = await createTicket({ eventId: id });
    await setTicketStatus(first.id, 'declined');
    const results = await Promise.all(Array.from({ length: BUYERS }, () => purchase(id)));
    assert.equal(results.filter((result) => result.ok).length, 1);
    assert.equal(await countOccupying(id), 1);
  });
});
