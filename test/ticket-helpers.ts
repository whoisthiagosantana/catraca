// Apoio dos testes que precisam de ingressos e do gateway simulado.
//
// Nos testes não há worker rodando por conta própria: as cobranças ficam pendentes (os prazos são
// os reais) até o teste mandar o gateway responder (`answerGateway`) ou ligar o worker
// (`withGatewayWorker`, em geral junto de `setGatewayDelay`).
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { config } from '../src/config.ts';
import { query } from '../src/db.ts';
import type { EventInput } from '../src/domain/events.ts';
import { deliverDueCharges, startGatewayWorker } from '../src/domain/gateway-worker.ts';
import { getTicket, purchaseTicket } from '../src/domain/sales.ts';
import type { Channel, Ticket, TicketStatus } from '../src/domain/sales.ts';
import { SEED_USERS } from '../src/seed.ts';
import { createEventAs, publishAs } from './event-helpers.ts';
import type { Client, TestApp } from './helpers.ts';

export const CARD = {
  approved: '4000000000000001',
  declined: '4000000000000002',
  slowApproved: '4000000000000003',
  slowDeclined: '4000000000000004',
  other: '4000000000000009',
};

/** Evento criado e publicado pela interface (por padrão, da Alice). Devolve o id. */
export async function publishedEvent(
  app: TestApp,
  overrides: Partial<EventInput> = {},
  organizer: 'alice' | 'bruno' = 'alice',
): Promise<string> {
  const client = await app.loginAs(organizer);
  const id = await createEventAs(client, overrides);
  await publishAs(client, id);
  return id;
}

export async function userIdOf(who: keyof typeof SEED_USERS): Promise<string> {
  const result = await query<{ id: string }>('SELECT id FROM users WHERE email = $1', [SEED_USERS[who].email]);
  return result.rows[0]!.id;
}

/** Compra pela vitrine, com um cliente de participante já autenticado. */
export function buyAs(participant: Client, eventId: string, cardNumber: string = CARD.approved) {
  return participant.post(`/eventos/${eventId}/comprar`, { cardNumber });
}

export interface TicketOptions {
  eventId: string;
  /** Padrão: `pending`. Os demais são alcançados a partir de uma compra de verdade. */
  status?: TicketStatus;
  channel?: Channel;
  userId?: string;
  buyerEmail?: string;
  /** Só para `pending`: define o que o gateway vai responder. */
  cardNumber?: string;
  checkedIn?: boolean;
}

/**
 * Cria um ingresso em um evento publicado, não cancelado e com vaga. `confirmed` e `declined`
 * vêm da resposta do gateway; `cancelled` e `refunded` são gravados direto no banco, com a
 * cobrança ainda sem resposta (como em uma resposta tardia). `checkedIn` marca o check-in.
 */
export async function createTicket(options: TicketOptions): Promise<Ticket> {
  const { eventId, status = 'pending', channel = 'web', userId, checkedIn = false } = options;
  const byStatus = status === 'declined' ? CARD.declined : CARD.approved;
  const result = await purchaseTicket({
    eventId,
    userId,
    channel,
    buyerEmail: options.buyerEmail ?? SEED_USERS.carla.email,
    cardNumber: options.cardNumber ?? byStatus,
  });
  assert.ok(result.ok, `compra de teste recusada: ${result.ok ? '' : result.error}`);
  const { id } = result.ticket;
  if (status === 'confirmed' || status === 'declined') await answerGateway(id);
  if (status === 'cancelled' || status === 'refunded') await setTicketStatus(id, status);
  if (checkedIn) await query('UPDATE tickets SET checked_in_at = now() WHERE id = $1', [id]);
  const ticket = (await getTicket(id))!;
  assert.equal(ticket.status, status);
  return ticket;
}

/** Ajuste direto no banco, para montar cenários. */
export async function setTicketStatus(ticketId: string, status: TicketStatus): Promise<void> {
  await query('UPDATE tickets SET status = $2 WHERE id = $1', [ticketId, status]);
}

export async function statusOf(ticketId: string): Promise<TicketStatus> {
  return (await getTicket(ticketId))!.status;
}

/**
 * Faz o gateway responder agora (um ingresso, ou todos com resposta ainda não entregue),
 * vencendo o prazo no banco e passando uma entrega do worker. Devolve quantas respostas entregou.
 */
export async function answerGateway(ticketId?: string): Promise<number> {
  assert.equal(config.appEnv, 'test', 'answerGateway só pode rodar com APP_ENV=test');
  await query(
    `UPDATE gateway_charges SET respond_at = now()
      WHERE delivered_at IS NULL AND ($1::text IS NULL OR ticket_id = $1)`,
    [ticketId ?? null],
  );
  return deliverDueCharges();
}

/** Atraso do gateway nas compras feitas até o fim do teste `t` (variável só lida em teste). */
export function setGatewayDelay(t: TestContext, delayMs: number): void {
  const previous = process.env.GATEWAY_TEST_DELAY_MS;
  process.env.GATEWAY_TEST_DELAY_MS = String(delayMs);
  t.after(() => {
    if (previous === undefined) delete process.env.GATEWAY_TEST_DELAY_MS;
    else process.env.GATEWAY_TEST_DELAY_MS = previous;
  });
}

/** Roda `fn` com o worker do gateway ligado, como no produto, e o desliga no fim. */
export async function withGatewayWorker<T>(fn: () => Promise<T>): Promise<T> {
  const worker = startGatewayWorker();
  try {
    return await fn();
  } finally {
    await worker.stop();
  }
}

/** Espera o ingresso chegar ao status; falha após `timeoutMs`. */
export async function waitForStatus(ticketId: string, status: TicketStatus, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let current = await statusOf(ticketId);
  while (current !== status && Date.now() < deadline) {
    await sleep(50);
    current = await statusOf(ticketId);
  }
  assert.equal(current, status, `status de ${ticketId} após ${timeoutMs} ms`);
}

/** Pendentes e confirmados do evento, contados direto no banco. */
export async function countOccupying(eventId: string): Promise<number> {
  const result = await query<{ n: number }>(
    `SELECT count(*)::int AS n FROM tickets WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
    [eventId],
  );
  return result.rows[0]!.n;
}
