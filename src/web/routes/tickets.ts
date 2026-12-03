// Compra na vitrine e "Meus ingressos" do participante.
import { Router } from 'express';
import type { Response } from 'express';
import { requireParticipant, signedInUser } from '../../auth/guards.ts';
import { listTicketsOfUser, purchaseTicket } from '../../domain/sales.ts';
import type { TicketStatus, UserTicket } from '../../domain/sales.ts';
import { field } from '../form.ts';
import { html } from '../html.ts';
import type { Page } from '../layout.ts';
import { sendNotFound, sendPage } from '../respond.ts';
import { INVALID_CARD_MESSAGE, SOLD_OUT_MESSAGE } from '../ticket-messages.ts';

const statusLabels: Record<TicketStatus, string> = {
  pending: 'pendente',
  confirmed: 'confirmado',
  declined: 'recusado',
  cancelled: 'cancelado',
  refunded: 'estornado',
};

function sendRefusal(res: Response, status: number, message: string): void {
  sendPage(
    res,
    {
      title: 'Compra não realizada',
      body: html`<h1>Compra não realizada</h1>
        <p role="alert">${message}</p>
        <p><a href="/">Voltar para os eventos</a></p>`,
    },
    status,
  );
}

function myTicketsPage(tickets: UserTicket[]): Page {
  return {
    title: 'Meus ingressos',
    body: html`<h1>Meus ingressos</h1>
      ${tickets.length === 0 && html`<p>Você ainda não tem ingressos.</p>`}
      ${tickets.map(
        (ticket) => html`<article data-ticket-id="${ticket.id}">
          <h2>${ticket.eventName}</h2>
          <p>Status: <span data-field="status">${statusLabels[ticket.status]}</span></p>
          <p>Código: <code data-field="code">${ticket.code}</code></p>
        </article>`,
      )}`,
  };
}

export function ticketsRouter(): Router {
  const router = Router();

  router.post('/eventos/:id/comprar', requireParticipant, async (req, res) => {
    const user = signedInUser(res);
    const result = await purchaseTicket({
      eventId: String(req.params.id),
      userId: user.id,
      buyerEmail: user.email,
      cardNumber: field(req, 'cardNumber'),
      channel: 'web',
    });
    if (result.ok) return res.redirect(303, '/meus-ingressos');
    if (result.error === 'event_not_available') return sendNotFound(res);
    if (result.error === 'sold_out') return sendRefusal(res, 409, SOLD_OUT_MESSAGE);
    sendRefusal(res, 422, INVALID_CARD_MESSAGE);
  });

  router.get('/meus-ingressos', requireParticipant, async (_req, res) => {
    sendPage(res, myTicketsPage(await listTicketsOfUser(signedInUser(res).id)));
  });

  return router;
}
