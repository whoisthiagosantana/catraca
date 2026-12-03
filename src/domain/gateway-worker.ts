// Entrega das respostas do gateway simulado. As cobranças ficam no banco: reiniciar o app não
// perde respostas.
import { query, withTx } from '../db.ts';
import { lockEvent } from './events.ts';

const INTERVAL_MS = 200;

interface DueCharge {
  ticketId: string;
  eventId: string;
}

/** Uma transação por cobrança (ordem das travas: evento, depois ingresso). */
function deliver({ ticketId, eventId }: DueCharge): Promise<boolean> {
  return withTx(async (client) => {
    await lockEvent(client, eventId);
    const charge = await client.query<{ approve: boolean }>(
      `UPDATE gateway_charges SET delivered_at = now()
        WHERE ticket_id = $1 AND delivered_at IS NULL
        RETURNING approve`,
      [ticketId],
    );
    if (!charge.rows[0]) return false;
    // Só ingresso ainda pendente muda: resposta tardia não altera o que já saiu desse status (R11).
    await client.query(`UPDATE tickets SET status = $2 WHERE id = $1 AND status = 'pending'`, [
      ticketId,
      charge.rows[0].approve ? 'confirmed' : 'declined',
    ]);
    return true;
  });
}

/** Entrega as cobranças vencidas e ainda não entregues; devolve quantas entregou. */
export async function deliverDueCharges(): Promise<number> {
  const due = await query<DueCharge>(
    `SELECT c.ticket_id AS "ticketId", t.event_id AS "eventId"
       FROM gateway_charges c JOIN tickets t ON t.id = c.ticket_id
      WHERE c.delivered_at IS NULL AND c.respond_at <= now()
      ORDER BY c.respond_at`,
  );
  let delivered = 0;
  for (const charge of due.rows) {
    try {
      if (await deliver(charge)) delivered++;
    } catch (error) {
      // A cobrança continua pendente de entrega e volta na próxima passada.
      console.error(`Falha ao entregar a resposta do gateway de ${charge.ticketId}:`, error);
    }
  }
  return delivered;
}

export interface GatewayWorker {
  /** Para de agendar e espera a passada em curso. */
  stop(): Promise<void>;
}

/** Procura cobranças vencidas a cada 200 ms, sem sobrepor passadas. */
export function startGatewayWorker(): GatewayWorker {
  let stopped = false;
  let running: Promise<void> = Promise.resolve();
  let timer = setTimeout(tick, INTERVAL_MS);

  function tick(): void {
    running = deliverDueCharges()
      .then(
        () => {},
        (error) => console.error('Falha ao consultar as cobranças do gateway:', error),
      )
      .then(() => {
        if (!stopped) timer = setTimeout(tick, INTERVAL_MS);
      });
  }

  return {
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await running;
    },
  };
}
