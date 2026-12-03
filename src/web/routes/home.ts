import { Router } from 'express';
import { listEventsOnSale } from '../../domain/events.ts';
import type { Event } from '../../domain/events.ts';
import { formatMoney } from '../../domain/money.ts';
import { formatDateTime } from '../../domain/time.ts';
import { html } from '../html.ts';
import type { Html } from '../html.ts';
import { sendPage } from '../respond.ts';

function eventCard(event: Event): Html {
  return html`<article data-event-id="${event.id}">
    <h2>${event.name}</h2>
    <p>${formatDateTime(event.startsAt)} — ${event.venue}</p>
    <p>${formatMoney(event.priceCents)}</p>
  </article>`;
}

/** Vitrine: os eventos à venda, visíveis também para o visitante. */
export function homeRouter(): Router {
  const router = Router();
  router.get('/', async (_req, res) => {
    const events = await listEventsOnSale();
    sendPage(res, {
      title: 'Início',
      body: html`<h1>Catraca</h1>
        <p>Ingressos para shows em bar, workshops e meetups.</p>
        ${events.length === 0 && html`<p>Nenhum evento à venda no momento.</p>`}
        ${events.map(eventCard)}`,
    });
  });
  return router;
}
