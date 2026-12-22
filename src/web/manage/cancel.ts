// Seção "cancelamento" da página de gestão. Ponto de extensão: ver `ManageSection` em `page.ts`.
import type { Router } from 'express';
import { cancelEvent } from '../../domain/cancel.ts';
import { eventState } from '../../domain/events.ts';
import { html } from '../html.ts';
import type { Html } from '../html.ts';
import { sendNotFound } from '../respond.ts';
import { managePath, ownedEvent, sendManagePage } from './page.ts';
import type { ManageContext } from './page.ts';

/** Só o evento publicado e não cancelado tem o botão; a recusa de um POST aparece em qualquer estado. */
export async function section({ event, result }: ManageContext): Promise<Html> {
  return html`${result?.source === 'cancel' && html`<p role="alert">${result.message}</p>`}
    ${eventState(event) === 'published' &&
    html`<h2>Cancelamento</h2>
      <p>O cancelamento não pode ser desfeito: os ingressos confirmados são estornados e os pendentes, cancelados.</p>
      <form method="post" action="${managePath(event.id)}/cancelar">
        <button type="submit">Cancelar evento</button>
      </form>`}`;
}

export function routes(router: Router): void {
  router.post('/cancelar', async (_req, res) => {
    const { id } = ownedEvent(res);
    const result = await cancelEvent(id);
    if (result.ok) return res.redirect(303, managePath(id));
    if (result.error === 'not_found') return sendNotFound(res);
    await sendManagePage(res, { status: 409, result: { source: 'cancel', message: result.message } });
  });
}
