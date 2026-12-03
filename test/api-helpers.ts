// Apoio dos testes que usam a API de parceiros (autenticada com a chave do ambiente de teste).
import assert from 'node:assert/strict';
import { config } from '../src/config.ts';
import type { TicketStatus } from '../src/domain/sales.ts';
import type { RequestOptions, TestApp, TestResponse } from './helpers.ts';
import { CARD } from './ticket-helpers.ts';

export const BUYER = 'cliente@parceiro.test';

export interface PartnerEvent {
  id: string;
  name: string;
  startsAt: string;
  priceCents: number;
  availableSeats: number;
}

export interface PartnerPurchase {
  ticketId: string;
  code: string;
  status: TicketStatus;
}

export interface PartnerTicket extends PartnerPurchase {
  eventId: string;
  checkedIn: boolean;
}

/** Requisição com a chave certa; `options.headers` acrescenta ou substitui cabeçalhos. */
export function partnerRequest(app: TestApp, path: string, options: RequestOptions = {}): Promise<TestResponse> {
  return app.api().request(path, { ...options, headers: { 'x-api-key': config.partnerApiKey, ...options.headers } });
}

export const purchasePath = (eventId: string) => `/api/partner/events/${eventId}/purchases`;

/** `POST` de compra; o corpo padrão é válido, com cartão que o gateway aprova. */
export function partnerBuy(
  app: TestApp,
  eventId: string,
  body: unknown = { buyerEmail: BUYER, cardNumber: CARD.approved },
): Promise<TestResponse> {
  return partnerRequest(app, purchasePath(eventId), { method: 'POST', json: body });
}

/** Compra que tem de dar certo. */
export async function partnerPurchase(
  app: TestApp,
  eventId: string,
  cardNumber: string = CARD.approved,
): Promise<PartnerPurchase> {
  const response = await partnerBuy(app, eventId, { buyerEmail: BUYER, cardNumber });
  assert.equal(response.status, 202, response.text);
  return response.json();
}

export async function partnerEvents(app: TestApp): Promise<PartnerEvent[]> {
  const response = await partnerRequest(app, '/api/partner/events');
  assert.equal(response.status, 200, response.text);
  return response.json();
}

/** O evento como a listagem o mostra; `undefined` se não estiver à venda. */
export async function partnerEvent(app: TestApp, eventId: string): Promise<PartnerEvent | undefined> {
  return (await partnerEvents(app)).find((event) => event.id === eventId);
}

export async function partnerTicket(app: TestApp, ticketId: string): Promise<PartnerTicket> {
  const response = await partnerRequest(app, `/api/partner/tickets/${ticketId}`);
  assert.equal(response.status, 200, response.text);
  return response.json();
}

/** Status e corpo JSON, para comparar a resposta inteira de uma vez. */
export function answer(response: TestResponse): { status: number; body: unknown } {
  return { status: response.status, body: response.json() };
}
