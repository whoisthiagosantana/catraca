// Página de gestão de um evento (R04): dados, edição, publicação e as seções de extensão,
// cada uma em seu módulo (`section` e `routes`).
import type { Response, Router } from 'express';
import { signedInUser } from '../../auth/guards.ts';
import { pool } from '../../db.ts';
import { eventState, getOwnedEvent } from '../../domain/events.ts';
import type { Event, EventInput } from '../../domain/events.ts';
import { formatMoney, toMoneyInput } from '../../domain/money.ts';
import { occupiedSeats } from '../../domain/occupancy.ts';
import { formatDateTime, toLocalInput } from '../../domain/time.ts';
import { eventFields, stateLabels } from '../event-form.ts';
import { html } from '../html.ts';
import type { Html } from '../html.ts';
import { sendNotFound, sendPage } from '../respond.ts';
import * as cancel from './cancel.ts';
import * as checkin from './checkin.ts';
import * as panel from './panel.ts';

/** Resultado de uma ação na gestão; cada parte da página mostra só o que é seu. */
export interface ManageResult {
  source: 'event' | 'panel' | 'checkin' | 'cancel';
  message: string;
}

export interface ManageContext {
  event: Event;
  occupied: number;
  result?: ManageResult;
}

export interface ManageSection {
  section(ctx: ManageContext): Promise<Html>;
  /**
   * Registra POSTs relativos a `/organizador/eventos/:id`. O papel e o dono já foram conferidos,
   * e o evento está em `res.locals.event` (ver `ownedEvent`).
   */
  routes(router: Router): void;
}

/** Na ordem em que aparecem na página. */
export function manageSections(): ManageSection[] {
  return [panel, checkin, cancel];
}

export function managePath(eventId: string): string {
  return `/organizador/eventos/${eventId}`;
}

/** O evento do organizador logado, carregado antes das rotas de `/organizador/eventos/:id`. */
export function ownedEvent(res: Response): Event {
  const event = res.locals.event as Event | undefined;
  if (!event) throw new Error('Rota sem checagem de dono do evento');
  return event;
}

export interface ManageOptions {
  status?: number;
  result?: ManageResult;
  /** Valores a devolver no formulário de edição (após recusa). */
  form?: EventInput;
}

function inputOf(event: Event): EventInput {
  return {
    name: event.name,
    startsAt: toLocalInput(event.startsAt),
    venue: event.venue,
    capacity: String(event.capacity),
    price: toMoneyInput(event.priceCents),
  };
}

/**
 * (Re)renderiza a gestão do evento de `res.locals.event`, relendo-o do banco, com o resultado
 * e o status HTTP escolhidos.
 */
export async function sendManagePage(res: Response, options: ManageOptions = {}): Promise<void> {
  const event = await getOwnedEvent(ownedEvent(res).id, signedInUser(res).id);
  if (!event) return sendNotFound(res);
  const ctx: ManageContext = {
    event,
    occupied: await occupiedSeats(pool, event.id),
    result: options.result,
  };
  const sections: Html[] = [];
  for (const module of manageSections()) sections.push(await module.section(ctx));

  const state = eventState(event);
  const path = managePath(event.id);
  const body = html`<p><a href="/organizador">Meus eventos</a></p>
    <h1>${event.name}</h1>
    <dl>
      <dt>Estado</dt><dd data-field="state">${stateLabels[state]}</dd>
      <dt>Início</dt><dd data-field="startsAt">${formatDateTime(event.startsAt)}</dd>
      <dt>Local</dt><dd data-field="venue">${event.venue}</dd>
      <dt>Lotação</dt><dd data-field="capacity">${event.capacity}</dd>
      <dt>Preço</dt><dd data-field="price">${formatMoney(event.priceCents)}</dd>
    </dl>
    ${options.result?.source === 'event' && html`<p role="alert">${options.result.message}</p>`}
    ${state !== 'cancelled' &&
    html`<h2>Editar</h2>
      <form method="post" action="${path}/editar">
        ${eventFields(options.form ?? inputOf(event))}
        <button type="submit">Salvar</button>
      </form>`}
    ${state === 'draft' &&
    html`<form method="post" action="${path}/publicar"><button type="submit">Publicar</button></form>`}
    ${sections}`;

  sendPage(res, { title: event.name, body }, options.status);
}
