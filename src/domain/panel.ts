// Painel de um evento (R12): os seis números, somando os ingressos de todos os canais.
import type { Db } from '../db.ts';
import type { Event } from './events.ts';
import { availableSeats } from './occupancy.ts';

export interface PanelNumbers {
  /** Inclui os que já passaram pelo check-in. */
  confirmed: number;
  pending: number;
  /** Confirmados com check-in. */
  checkins: number;
  available: number;
  /** Em centavos: soma do preço pago (o vigente na compra) pelos confirmados. */
  revenue: number;
  refunded: number;
}

interface TicketTotals {
  confirmed: number;
  pending: number;
  checkins: number;
  /** `bigint` do PostgreSQL, que o driver entrega como texto. */
  revenue: string;
  refunded: number;
}

/**
 * Uma única consulta agregada, para os números saírem do mesmo instante dos ingressos (as vagas
 * disponíveis inclusive).
 */
export async function eventPanel(
  db: Db,
  event: Pick<Event, 'id' | 'capacity' | 'cancelledAt'>,
): Promise<PanelNumbers> {
  const result = await db.query<TicketTotals>(
    `SELECT count(*) FILTER (WHERE status = 'confirmed')::int AS confirmed,
            count(*) FILTER (WHERE status = 'pending')::int AS pending,
            count(*) FILTER (WHERE status = 'confirmed' AND checked_in_at IS NOT NULL)::int AS checkins,
            COALESCE(sum(price_cents) FILTER (WHERE status = 'confirmed'), 0)::bigint AS revenue,
            count(*) FILTER (WHERE status = 'refunded')::int AS refunded
       FROM tickets
      WHERE event_id = $1`,
    [event.id],
  );
  const { confirmed, pending, checkins, revenue, refunded } = result.rows[0]!;
  return {
    confirmed,
    pending,
    checkins,
    available: availableSeats(event, confirmed + pending),
    revenue: Number(revenue),
    refunded,
  };
}
