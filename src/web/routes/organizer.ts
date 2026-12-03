import { Router } from 'express';
import type { Request, RequestHandler, Response } from 'express';
import { requireOrganizer, signedInUser } from '../../auth/guards.ts';
import { createEvent, eventState, getOwnedEvent, listOwnedEvents, publishEvent, updateEvent } from '../../domain/events.ts';
import type { Event, EventFailure, EventInput } from '../../domain/events.ts';
import { formatDateTime } from '../../domain/time.ts';
import { eventFields, stateLabels } from '../event-form.ts';
import { field } from '../form.ts';
import { html } from '../html.ts';
import type { Page } from '../layout.ts';
import { managePath, manageSections, ownedEvent, sendManagePage } from '../manage/page.ts';
import { sendNotFound, sendPage } from '../respond.ts';

const emptyInput: EventInput = { name: '', startsAt: '', venue: '', capacity: '', price: '' };

function readInput(req: Request): EventInput {
  return {
    name: field(req, 'name'),
    startsAt: field(req, 'startsAt'),
    venue: field(req, 'venue'),
    capacity: field(req, 'capacity'),
    price: field(req, 'price'),
  };
}

function listPage(userName: string, events: Event[]): Page {
  return {
    title: 'Área do organizador',
    body: html`<h1>Área do organizador</h1>
      <p>Olá, ${userName}.</p>
      <p><a href="/organizador/eventos/novo">Novo evento</a></p>
      ${events.length === 0 && html`<p>Você ainda não tem eventos.</p>`}
      <ul>
        ${events.map(
          (event) => html`<li data-event-id="${event.id}">
            <a href="${managePath(event.id)}">${event.name}</a>
            — ${formatDateTime(event.startsAt)} — <span data-field="state">${stateLabels[eventState(event)]}</span>
          </li>`,
        )}
      </ul>`,
  };
}

function newEventPage(values: EventInput, error?: string): Page {
  return {
    title: 'Novo evento',
    body: html`<h1>Novo evento</h1>
      ${error && html`<p role="alert">${error}</p>`}
      <form method="post" action="/organizador/eventos">
        ${eventFields(values)}
        <button type="submit">Criar evento</button>
      </form>
      <p><a href="/organizador">Meus eventos</a></p>`,
  };
}

/** Recusa de edição ou publicação, mostrada na própria gestão. */
async function sendFailure(res: Response, failure: EventFailure, form?: EventInput): Promise<void> {
  if (failure.error === 'not_found') return sendNotFound(res);
  await sendManagePage(res, {
    status: failure.error === 'cancelled' ? 409 : 422,
    result: { source: 'event', message: failure.message },
    form,
  });
}

/** Checagem de dono (R13): o que não é seu responde como o que não existe. */
const loadOwnedEvent: RequestHandler<{ id: string }> = async (req, res, next) => {
  const event = await getOwnedEvent(req.params.id, signedInUser(res).id);
  if (!event) return sendNotFound(res);
  res.locals.event = event;
  next();
};

/** Rotas de um evento, montadas em `/organizador/eventos/:id`. */
function eventRouter(): Router {
  const router = Router({ mergeParams: true });
  router.use(loadOwnedEvent as RequestHandler);

  router.get('/', (_req, res) => sendManagePage(res));

  router.post('/editar', async (req, res) => {
    const input = readInput(req);
    const result = await updateEvent(ownedEvent(res).id, input);
    if (!result.ok) return sendFailure(res, result, input);
    res.redirect(303, managePath(result.event.id));
  });

  router.post('/publicar', async (_req, res) => {
    const result = await publishEvent(ownedEvent(res).id);
    if (!result.ok) return sendFailure(res, result);
    res.redirect(303, managePath(result.event.id));
  });

  for (const module of manageSections()) module.routes(router);
  return router;
}

/** Área do organizador, montada em `/organizador`; toda rota daqui exige o papel. */
export function organizerRouter(): Router {
  const router = Router();
  router.use(requireOrganizer);

  router.get('/', async (_req, res) => {
    const user = signedInUser(res);
    sendPage(res, listPage(user.name, await listOwnedEvents(user.id)));
  });

  router.get('/eventos/novo', (_req, res) => sendPage(res, newEventPage(emptyInput)));

  router.post('/eventos', async (req, res) => {
    const input = readInput(req);
    const result = await createEvent(signedInUser(res).id, input);
    if (result.ok) return res.redirect(303, managePath(result.event.id));
    if (result.error === 'not_found') return sendNotFound(res);
    sendPage(res, newEventPage(input, result.message), 422);
  });

  router.use('/eventos/:id', eventRouter());
  return router;
}
