// Cancelamento de evento (R11): irreversível, com efeito sobre os ingressos na mesma transação.
import { withTx } from '../db.ts';
import { lockEvent } from './events.ts';

export const DRAFT_MESSAGE = 'Só um evento publicado pode ser cancelado';
export const ALREADY_CANCELLED_MESSAGE = 'Evento já cancelado';

export type CancelResult =
  | { ok: true }
  | { ok: false; error: 'draft' | 'cancelled'; message: string }
  | { ok: false; error: 'not_found' };

/**
 * Cancela um evento publicado: confirmados viram estornados e pendentes viram cancelados. A trava
 * do evento serializa com compra, edição e entrega do gateway; a resposta que chegar depois não
 * encontra mais o ingresso pendente. Quem chama já conferiu o dono.
 */
export function cancelEvent(eventId: string): Promise<CancelResult> {
  return withTx<CancelResult>(async (client) => {
    const event = await lockEvent(client, eventId);
    if (!event) return { ok: false, error: 'not_found' };
    if (event.cancelledAt) return { ok: false, error: 'cancelled', message: ALREADY_CANCELLED_MESSAGE };
    if (!event.publishedAt) return { ok: false, error: 'draft', message: DRAFT_MESSAGE };

    await client.query('UPDATE events SET cancelled_at = now() WHERE id = $1', [event.id]);
    // Um único comando, em seguida à trava: enxerga tudo o que as compras anteriores gravaram.
    await client.query(
      `UPDATE tickets SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END
        WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
      [event.id],
    );
    return { ok: true };
  });
}
