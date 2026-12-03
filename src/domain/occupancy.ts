import type { Db } from '../db.ts';

/** Vagas ocupadas de um evento. Ainda não há ingressos: a contagem real chega com as vendas. */
export async function occupiedSeats(_db: Db, _eventId: string): Promise<number> {
  return 0;
}
