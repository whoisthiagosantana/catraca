// Vagas de um evento (R05). Ocupam vaga os ingressos pendentes e os confirmados.
import type { Db } from '../db.ts';
import type { Event } from './events.ts';

const OCCUPYING = `('pending', 'confirmed')`;

/**
 * Vagas ocupadas de um evento. Para decidir uma escrita (compra, redução de lotação), chame na
 * transação que já travou o evento com `lockEvent`, em comando posterior à trava.
 */
export async function occupiedSeats(db: Db, eventId: string): Promise<number> {
  return (await occupiedSeatsByEvent(db, [eventId])).get(eventId) ?? 0;
}

/** Vagas ocupadas de vários eventos; evento sem ocupação fica fora do mapa. */
export async function occupiedSeatsByEvent(db: Db, eventIds: string[]): Promise<Map<string, number>> {
  const result = await db.query<{ eventId: string; occupied: number }>(
    `SELECT event_id AS "eventId", count(*)::int AS occupied FROM tickets
      WHERE event_id = ANY($1) AND status IN ${OCCUPYING}
      GROUP BY event_id`,
    [eventIds],
  );
  return new Map(result.rows.map((row) => [row.eventId, row.occupied]));
}

/** Lotação menos ocupadas, nunca negativo; evento cancelado não tem vagas. */
export function availableSeats(event: Pick<Event, 'capacity' | 'cancelledAt'>, occupied: number): number {
  return event.cancelledAt ? 0 : Math.max(0, event.capacity - occupied);
}
