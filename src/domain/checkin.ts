// Check-in na entrada do evento (R10).
import { withTx } from '../db.ts';
import { lockEvent } from './events.ts';
import type { TicketStatus } from './sales.ts';

export const CHECKIN_MESSAGES = {
  invalid: 'Ingresso inválido para este evento',
  cancelled: 'Evento cancelado',
  notConfirmed: 'Ingresso não confirmado',
  used: 'Ingresso já utilizado',
  allowed: 'Entrada liberada',
} as const;

export type CheckinOutcome = keyof typeof CHECKIN_MESSAGES;

interface FoundTicket {
  id: string;
  status: TicketStatus;
  checkedInAt: Date | null;
}

/**
 * Faz o check-in do ingresso de código `code` no evento; a primeira situação verdadeira de R10
 * define o resultado, e só `allowed` grava. O código é aparado e não diferencia maiúsculas.
 * Quem chama já conferiu o dono do evento.
 */
export async function checkIn(eventId: string, code: string): Promise<CheckinOutcome> {
  const wanted = code.trim().toUpperCase();
  return withTx<CheckinOutcome>(async (client) => {
    const event = await lockEvent(client, eventId);
    // O PostgreSQL não aceita byte nulo em texto; nenhum código o contém.
    if (!event || wanted.includes('\0')) return 'invalid';
    const found = await client.query<FoundTicket>(
      `SELECT id, status, checked_in_at AS "checkedInAt" FROM tickets WHERE event_id = $1 AND code = $2`,
      [event.id, wanted],
    );
    const ticket = found.rows[0];
    if (!ticket) return 'invalid';
    if (event.cancelledAt) return 'cancelled';
    if (ticket.status !== 'confirmed') return 'notConfirmed';
    if (ticket.checkedInAt) return 'used';
    const updated = await client.query(
      `UPDATE tickets SET checked_in_at = now()
        WHERE id = $1 AND checked_in_at IS NULL AND status = 'confirmed'`,
      [ticket.id],
    );
    return updated.rowCount === 1 ? 'allowed' : 'used';
  });
}
