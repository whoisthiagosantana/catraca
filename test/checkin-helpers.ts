// Apoio dos testes de check-in e painel: envio do formulário e leitura da página de gestão.
import assert from 'node:assert/strict';
import { query } from '../src/db.ts';
import type { Client, TestResponse } from './helpers.ts';

export const managePath = (eventId: string) => `/organizador/eventos/${eventId}`;

export function postCheckin(client: Client, eventId: string, code: string): Promise<TestResponse> {
  return client.post(`${managePath(eventId)}/checkin`, { code });
}

/** A mensagem exibida; falha se a página não for a gestão com um único resultado. */
export function checkinResult(response: TestResponse): string {
  assert.equal(response.status, 200, response.text);
  const results = [...response.text.matchAll(/<p data-testid="checkin-result">([^<]*)<\/p>/g)];
  assert.equal(results.length, 1, response.text);
  return results[0]![1]!;
}

export async function checkinMessage(client: Client, eventId: string, code: string): Promise<string> {
  return checkinResult(await postCheckin(client, eventId, code));
}

/** Rótulo e valor de cada número do painel, como a página os mostra. */
export async function panelOf(client: Client, eventId: string): Promise<Record<string, [string, string]>> {
  const response = await client.get(managePath(eventId));
  assert.equal(response.status, 200, response.text);
  const metrics = response.text.matchAll(/<dt>([^<]*)<\/dt>\s*<dd data-metric="(\w+)">([^<]*)<\/dd>/g);
  return Object.fromEntries([...metrics].map(([, label, metric, value]) => [metric!, [label!, value!]]));
}

export interface PanelValues {
  confirmed: number;
  pending: number;
  checkins: number;
  available: number;
  revenue: string;
  refunded: number;
}

/** O painel inteiro esperado, com os rótulos, no formato de `panelOf`. */
export function panelShowing(values: PanelValues): Record<string, [string, string]> {
  return {
    confirmed: ['Confirmados', String(values.confirmed)],
    pending: ['Pendentes', String(values.pending)],
    checkins: ['Check-ins', String(values.checkins)],
    available: ['Vagas disponíveis', String(values.available)],
    revenue: ['Receita', values.revenue],
    refunded: ['Estornados', String(values.refunded)],
  };
}

export async function checkedInAt(ticketId: string): Promise<Date | null> {
  const result = await query<{ at: Date | null }>('SELECT checked_in_at AS at FROM tickets WHERE id = $1', [ticketId]);
  return result.rows[0]!.at;
}

export async function countCheckins(): Promise<number> {
  const result = await query<{ n: number }>('SELECT count(*)::int AS n FROM tickets WHERE checked_in_at IS NOT NULL');
  return result.rows[0]!.n;
}
