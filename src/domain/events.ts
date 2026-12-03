import { pool, query, withTx } from '../db.ts';
import type { Db } from '../db.ts';
import { newId } from '../ids.ts';
import { MAX_INT, MAX_TEXT } from './limits.ts';
import { formatMoney, parseMoney } from './money.ts';
import { occupiedSeats } from './occupancy.ts';
import { parseLocalDateTime } from './time.ts';

export interface Event {
  id: string;
  organizerId: string;
  name: string;
  venue: string;
  startsAt: Date;
  capacity: number;
  priceCents: number;
  publishedAt: Date | null;
  cancelledAt: Date | null;
}

export type EventState = 'draft' | 'published' | 'cancelled';

export function eventState(event: Event): EventState {
  if (event.cancelledAt) return 'cancelled';
  return event.publishedAt ? 'published' : 'draft';
}

/** Campos como chegam do formulário. */
export interface EventInput {
  name: string;
  startsAt: string;
  venue: string;
  capacity: string;
  price: string;
}

export const CANCELLED_MESSAGE = 'Evento cancelado não pode ser alterado';

export type EventFailure =
  | { ok: false; error: 'invalid' | 'cancelled'; message: string }
  | { ok: false; error: 'not_found' };

export type EventResult = { ok: true; event: Event } | EventFailure;

const COLUMNS = `id, organizer_id AS "organizerId", name, venue, starts_at AS "startsAt", capacity,
  price_cents AS "priceCents", published_at AS "publishedAt", cancelled_at AS "cancelledAt"`;

async function findOne(db: Db, clause: string, params: string[]): Promise<Event | null> {
  // O PostgreSQL não aceita byte nulo em texto, e um id vindo da URL pode trazê-lo.
  if (params.some((param) => param.includes('\0'))) return null;
  const result = await db.query<Event>(`SELECT ${COLUMNS} FROM events ${clause}`, params);
  return result.rows[0] ?? null;
}

/**
 * Trava a linha do evento até o fim da transação e devolve o estado atual. Toda escrita que
 * dependa do estado ou da lotação de um evento roda em `withTx` e começa por aqui
 * (ordem das travas: evento, depois ingressos).
 */
export function lockEvent(client: Db, id: string): Promise<Event | null> {
  return findOne(client, 'WHERE id = $1 FOR UPDATE', [id]);
}

/** `null` tanto para id inexistente quanto para evento de outro organizador. */
export function getOwnedEvent(id: string, organizerId: string): Promise<Event | null> {
  return findOne(pool, 'WHERE id = $1 AND organizer_id = $2', [id, organizerId]);
}

export async function listOwnedEvents(organizerId: string): Promise<Event[]> {
  const result = await query<Event>(
    `SELECT ${COLUMNS} FROM events WHERE organizer_id = $1 ORDER BY starts_at, id`,
    [organizerId],
  );
  return result.rows;
}

/** Publicados e não cancelados, por data de início. */
export async function listEventsOnSale(): Promise<Event[]> {
  const result = await query<Event>(
    `SELECT ${COLUMNS} FROM events
      WHERE published_at IS NOT NULL AND cancelled_at IS NULL
      ORDER BY starts_at, id`,
  );
  return result.rows;
}

interface EventData {
  name: string;
  venue: string;
  startsAt: Date;
  capacity: number;
  priceCents: number;
}

type Validation = { ok: true; data: EventData } | { ok: false; error: 'invalid'; message: string };

function invalid(message: string): { ok: false; error: 'invalid'; message: string } {
  return { ok: false, error: 'invalid', message };
}

/** Regras de R01, aplicadas na criação e na edição. */
function validate(input: EventInput): Validation {
  const name = input.name.trim();
  const venue = input.venue.trim();
  const startsAtText = input.startsAt.trim();
  const capacityText = input.capacity.trim();
  const priceText = input.price.trim();
  if (!name || !venue || !startsAtText || !capacityText || !priceText) {
    return invalid('Preencha todos os campos');
  }
  if (name.length > MAX_TEXT) return invalid(`O nome pode ter no máximo ${MAX_TEXT} caracteres`);
  if (venue.length > MAX_TEXT) return invalid(`O local pode ter no máximo ${MAX_TEXT} caracteres`);

  const startsAt = parseLocalDateTime(startsAtText);
  if (!startsAt || startsAt.getTime() <= Date.now()) {
    return invalid('A data de início precisa estar no futuro');
  }
  const capacity = /^\d+$/.test(capacityText) ? Number(capacityText) : 0;
  if (capacity < 1) return invalid('A lotação precisa ser um inteiro maior ou igual a 1');
  if (capacity > MAX_INT) return invalid(`A lotação pode ser no máximo ${MAX_INT}`);

  const priceCents = parseMoney(priceText) ?? 0;
  if (priceCents <= 0) return invalid('O preço precisa ser maior que zero');
  if (priceCents > MAX_INT) return invalid(`O preço pode ser no máximo ${formatMoney(MAX_INT)}`);

  return { ok: true, data: { name, venue, startsAt, capacity, priceCents } };
}

/** O evento nasce rascunho (R02). */
export async function createEvent(organizerId: string, input: EventInput): Promise<EventResult> {
  const checked = validate(input);
  if (!checked.ok) return checked;
  const { name, venue, startsAt, capacity, priceCents } = checked.data;
  const result = await query<Event>(
    `INSERT INTO events (id, organizer_id, name, venue, starts_at, capacity, price_cents)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING ${COLUMNS}`,
    [newId('evt'), organizerId, name, venue, startsAt, capacity, priceCents],
  );
  return { ok: true, event: result.rows[0]! };
}

/** Trava o evento e só chama `change` se ele existir e não estiver cancelado. */
function changeEvent(
  id: string,
  change: (client: Db, event: Event) => Promise<EventResult>,
): Promise<EventResult> {
  return withTx(async (client) => {
    const event = await lockEvent(client, id);
    if (!event) return { ok: false, error: 'not_found' };
    if (event.cancelledAt) return { ok: false, error: 'cancelled', message: CANCELLED_MESSAGE };
    return change(client, event);
  });
}

/** Quem chama já conferiu o dono. */
export function updateEvent(id: string, input: EventInput): Promise<EventResult> {
  return changeEvent(id, async (client) => {
    const checked = validate(input);
    if (!checked.ok) return checked;
    const { name, venue, startsAt, capacity, priceCents } = checked.data;
    if (capacity < (await occupiedSeats(client, id))) {
      return invalid('A lotação não pode ficar menor que as vagas ocupadas');
    }
    const result = await client.query<Event>(
      `UPDATE events SET name = $2, venue = $3, starts_at = $4, capacity = $5, price_cents = $6
        WHERE id = $1
        RETURNING ${COLUMNS}`,
      [id, name, venue, startsAt, capacity, priceCents],
    );
    return { ok: true, event: result.rows[0]! };
  });
}

/** Publicar um evento já publicado não muda nada. Quem chama já conferiu o dono. */
export function publishEvent(id: string): Promise<EventResult> {
  return changeEvent(id, async (client) => {
    const result = await client.query<Event>(
      `UPDATE events SET published_at = COALESCE(published_at, now()) WHERE id = $1
        RETURNING ${COLUMNS}`,
      [id],
    );
    return { ok: true, event: result.rows[0]! };
  });
}
