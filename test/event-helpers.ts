// Apoio dos testes que precisam de um evento pronto, criado pela interface do organizador.
import assert from 'node:assert/strict';
import { query } from '../src/db.ts';
import type { EventInput } from '../src/domain/events.ts';
import { toLocalInput } from '../src/domain/time.ts';
import type { Client } from './helpers.ts';

/** `datetime-local` de Brasília a `days` dias de agora (negativo: passado). */
export function daysFromNow(days: number): string {
  return toLocalInput(new Date(Date.now() + days * 24 * 60 * 60 * 1000));
}

export function eventForm(overrides: Partial<EventInput> = {}): Record<string, string> {
  return {
    name: 'Show no Bar',
    startsAt: daysFromNow(30),
    venue: 'Bar do Zé',
    capacity: '2',
    price: '100,00',
    ...overrides,
  };
}

export async function createEventAs(organizer: Client, overrides: Partial<EventInput> = {}): Promise<string> {
  const response = await organizer.post('/organizador/eventos', eventForm(overrides));
  assert.equal(response.status, 303, response.text);
  return response.location!.split('/').at(-1)!;
}

export async function publishAs(organizer: Client, eventId: string): Promise<void> {
  const response = await organizer.post(`/organizador/eventos/${eventId}/publicar`);
  assert.equal(response.status, 303, response.text);
}

/** Marca o cancelamento direto no banco, sem tocar em ingressos. */
export async function markCancelled(eventId: string): Promise<void> {
  await query('UPDATE events SET cancelled_at = now() WHERE id = $1', [eventId]);
}
