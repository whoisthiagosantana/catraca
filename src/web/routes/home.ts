import { Router } from 'express';
import { currentUser } from '../../auth/guards.ts';
import type { User } from '../../auth/users.ts';
import { formatMoney } from '../../domain/money.ts';
import { listOnSaleWithSeats } from '../../domain/sales.ts';
import type { EventOnSale } from '../../domain/sales.ts';
import { formatDateTime } from '../../domain/time.ts';
import { html } from '../html.ts';
import type { Html } from '../html.ts';
import { sendPage } from '../respond.ts';
import { SOLD_OUT_MESSAGE } from '../ticket-messages.ts';

/** Sem vaga, o aviso; com vaga, o participante compra e o visitante é chamado a entrar. */
function purchaseArea(event: EventOnSale, user: User | null): Html {
  if (event.availableSeats === 0) return html`<p><strong>${SOLD_OUT_MESSAGE}</strong></p>`;
  const seats = html`<p>Vagas disponíveis: <span data-field="available">${event.availableSeats}</span></p>`;
  if (!user) return html`${seats}<p><a href="/entrar">Entre para comprar</a></p>`;
  if (user.role !== 'participant') return seats;
  return html`${seats}
    <form method="post" action="/eventos/${event.id}/comprar">
      <label>Número do cartão (16 dígitos) <input name="cardNumber" inputmode="numeric" autocomplete="off" required></label>
      <button type="submit">Comprar</button>
    </form>`;
}

function eventCard(event: EventOnSale, user: User | null): Html {
  return html`<article data-event-id="${event.id}">
    <h2>${event.name}</h2>
    <p>${formatDateTime(event.startsAt)} — ${event.venue}</p>
    <p>${formatMoney(event.priceCents)}</p>
    ${purchaseArea(event, user)}
  </article>`;
}

/** Vitrine: os eventos à venda, visíveis também para o visitante. */
export function homeRouter(): Router {
  const router = Router();
  router.get('/', async (_req, res) => {
    const events = await listOnSaleWithSeats();
    const user = currentUser(res);
    sendPage(res, {
      title: 'Início',
      body: html`<h1>Catraca</h1>
        <p>Ingressos para shows em bar, workshops e meetups.</p>
        ${events.length === 0 && html`<p>Nenhum evento à venda no momento.</p>`}
        ${events.map((event) => eventCard(event, user))}`,
    });
  });
  return router;
}
