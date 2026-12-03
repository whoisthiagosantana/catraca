// Rotas da API de parceiros (contrato fixo no PRD). Montadas depois da checagem da chave.
import express, { Router } from 'express';
import type { ErrorRequestHandler, Request, Response } from 'express';
import { isValidEmail } from '../domain/email.ts';
import { getTicket, listOnSaleWithSeats, purchaseTicket } from '../domain/sales.ts';
import { toIso } from '../domain/time.ts';
import { clientErrorStatus } from '../http-error.ts';

function sendError(res: Response, status: number, error: string): void {
  res.status(status).json({ error });
}

const sendInvalidRequest = (res: Response) => sendError(res, 422, 'invalid_request');

// O corpo é JSON qualquer que seja o `Content-Type` informado.
const readJson = express.json({ type: () => true });

/** Corpo que não dá para ler (JSON quebrado, grande demais...) é requisição inválida. */
const rejectUnreadableBody: ErrorRequestHandler = (error, _req, res, next) => {
  if (!clientErrorStatus(error)) return next(error);
  sendInvalidRequest(res);
};

interface PurchaseBody {
  buyerEmail: string;
  cardNumber: string;
}

/** Os dois campos, como texto e bem formados; `null` para qualquer outro corpo. */
function parsePurchase(body: unknown): PurchaseBody | null {
  const { buyerEmail, cardNumber } = (body ?? {}) as Record<string, unknown>;
  if (typeof buyerEmail !== 'string' || !isValidEmail(buyerEmail)) return null;
  if (typeof cardNumber !== 'string' || !/^\d{16}$/.test(cardNumber)) return null;
  return { buyerEmail, cardNumber };
}

export function partnerRouter(): Router {
  const router = Router();

  router.get('/events', async (_req, res) => {
    const events = await listOnSaleWithSeats();
    res.json(
      events.map((event) => ({
        id: event.id,
        name: event.name,
        startsAt: toIso(event.startsAt),
        priceCents: event.priceCents,
        availableSeats: event.availableSeats,
      })),
    );
  });

  // A ordem dos erros do contrato: o corpo (422) antes do evento (404) e das vagas (409).
  router.post('/events/:eventId/purchases', readJson, rejectUnreadableBody, async (req: Request, res: Response) => {
    const input = parsePurchase(req.body);
    if (!input) return sendInvalidRequest(res);
    const result = await purchaseTicket({ ...input, eventId: String(req.params.eventId), channel: 'partner' });
    if (result.ok) {
      const { id, code, status } = result.ticket;
      res.status(202).json({ ticketId: id, code, status });
      return;
    }
    if (result.error === 'event_not_available') return sendError(res, 404, result.error);
    if (result.error === 'sold_out') return sendError(res, 409, result.error);
    sendInvalidRequest(res);
  });

  router.get('/tickets/:ticketId', async (req, res) => {
    const ticket = await getTicket(String(req.params.ticketId));
    if (!ticket) return sendError(res, 404, 'ticket_not_found');
    const { id, code, eventId, status, checkedInAt } = ticket;
    res.json({ ticketId: id, code, eventId, status, checkedIn: checkedInAt !== null });
  });

  return router;
}
