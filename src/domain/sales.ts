// Vendas: a compra de um ingresso (todos os canais) e a consulta de ingressos.
import { randomBytes } from 'node:crypto';
import { pool, query, withTx } from '../db.ts';
import type { Db } from '../db.ts';
import { newId } from '../ids.ts';
import { listEventsOnSale, lockEvent } from './events.ts';
import type { Event } from './events.ts';
import { decide } from './gateway.ts';
import { availableSeats, occupiedSeats, occupiedSeatsByEvent } from './occupancy.ts';

export type TicketStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'refunded';
export type Channel = 'web' | 'partner';

export interface Ticket {
  id: string;
  eventId: string;
  userId: string | null;
  buyerEmail: string;
  code: string;
  channel: Channel;
  /** Preço do evento no momento da compra (R03). */
  priceCents: number;
  status: TicketStatus;
  checkedInAt: Date | null;
  createdAt: Date;
}

export interface PurchaseInput {
  eventId: string;
  /** Conta do participante; ausente nas compras de parceiro. */
  userId?: string;
  /** Já validado por quem chama (sem byte nulo, que o banco não aceita). */
  buyerEmail: string;
  cardNumber: string;
  channel: Channel;
}

export type PurchaseResult =
  | { ok: true; ticket: Ticket }
  | { ok: false; error: 'invalid_card' | 'event_not_available' | 'sold_out' };

const COLUMNS = `t.id, t.event_id AS "eventId", t.user_id AS "userId", t.buyer_email AS "buyerEmail",
  t.code, t.channel, t.price_cents AS "priceCents", t.status, t.checked_in_at AS "checkedInAt",
  t.created_at AS "createdAt"`;

const CARD_PATTERN = /^\d{16}$/;

// 32 símbolos, sem os ambíguos 0, O, 1 e I: cada byte aleatório vira um símbolo sem viés.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const CODE_ATTEMPTS = 5;

export function newTicketCode(): string {
  return Array.from(randomBytes(CODE_LENGTH), (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join('');
}

/** Insere o ingresso pendente; o banco garante o código único, e a colisão gera outro. */
async function insertTicket(
  client: Db,
  event: Event,
  input: PurchaseInput,
  generateCode: () => string,
): Promise<Ticket> {
  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
    const result = await client.query<Ticket>(
      `INSERT INTO tickets AS t (id, event_id, user_id, buyer_email, code, channel, price_cents, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')
       ON CONFLICT (code) DO NOTHING
       RETURNING ${COLUMNS}`,
      [newId('tkt'), event.id, input.userId ?? null, input.buyerEmail, generateCode(), input.channel, event.priceCents],
    );
    if (result.rows[0]) return result.rows[0];
  }
  throw new Error('Não foi possível gerar um código de ingresso único');
}

/**
 * Compra de um ingresso (R06, R07). Nasce pendente e ocupa vaga; a resposta do gateway é
 * entregue depois pelo worker. A trava do evento serializa as compras dele no banco, e a
 * contagem vem em comando posterior à trava, para enxergar o que a compra anterior gravou.
 */
export async function purchaseTicket(
  input: PurchaseInput,
  generateCode: () => string = newTicketCode,
): Promise<PurchaseResult> {
  if (!CARD_PATTERN.test(input.cardNumber)) return { ok: false, error: 'invalid_card' };
  return withTx<PurchaseResult>(async (client) => {
    const event = await lockEvent(client, input.eventId);
    if (!event || !event.publishedAt || event.cancelledAt) return { ok: false, error: 'event_not_available' };
    if (availableSeats(event, await occupiedSeats(client, event.id)) === 0) return { ok: false, error: 'sold_out' };

    const ticket = await insertTicket(client, event, input, generateCode);
    const { approve, delayMs } = decide(input.cardNumber);
    await client.query(
      `INSERT INTO gateway_charges (ticket_id, approve, respond_at)
       VALUES ($1, $2, now() + $3::int * interval '1 millisecond')`,
      [ticket.id, approve, delayMs],
    );
    return { ok: true, ticket };
  });
}

/** Ingresso de qualquer canal, pelo id. */
export async function getTicket(id: string): Promise<Ticket | null> {
  // O PostgreSQL não aceita byte nulo em texto, e um id vindo da URL pode trazê-lo.
  if (id.includes('\0')) return null;
  const result = await query<Ticket>(`SELECT ${COLUMNS} FROM tickets t WHERE t.id = $1`, [id]);
  return result.rows[0] ?? null;
}

export type UserTicket = Ticket & { eventName: string };

/** Os ingressos de uma conta, do mais recente para o mais antigo. */
export async function listTicketsOfUser(userId: string): Promise<UserTicket[]> {
  const result = await query<UserTicket>(
    `SELECT ${COLUMNS}, e.name AS "eventName"
       FROM tickets t JOIN events e ON e.id = t.event_id
      WHERE t.user_id = $1
      ORDER BY t.created_at DESC, t.id`,
    [userId],
  );
  return result.rows;
}

export type EventOnSale = Event & { availableSeats: number };

/** Eventos publicados e não cancelados, por data de início, com as vagas disponíveis. */
export async function listOnSaleWithSeats(): Promise<EventOnSale[]> {
  const events = await listEventsOnSale();
  const occupied = await occupiedSeatsByEvent(pool, events.map((event) => event.id));
  return events.map((event) => ({ ...event, availableSeats: availableSeats(event, occupied.get(event.id) ?? 0) }));
}
