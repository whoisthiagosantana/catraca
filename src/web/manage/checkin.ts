// Seção "check-in" da página de gestão. Ponto de extensão: ver `ManageSection` em `page.ts`.
import type { Router } from 'express';
import { CHECKIN_MESSAGES, checkIn } from '../../domain/checkin.ts';
import { field } from '../form.ts';
import { html } from '../html.ts';
import type { Html } from '../html.ts';
import { managePath, ownedEvent, sendManagePage } from './page.ts';
import type { ManageContext } from './page.ts';

/** O campo existe em qualquer estado do evento: quem decide a mensagem é a ordem de R10. */
export async function section(ctx: ManageContext): Promise<Html> {
  return html`<h2>Check-in</h2>
    ${ctx.result?.source === 'checkin' && html`<p data-testid="checkin-result">${ctx.result.message}</p>`}
    <form method="post" action="${managePath(ctx.event.id)}/checkin">
      <label>Código do ingresso <input name="code" autocomplete="off"></label>
      <button type="submit">Fazer check-in</button>
    </form>`;
}

export function routes(router: Router): void {
  router.post('/checkin', async (req, res) => {
    const outcome = await checkIn(ownedEvent(res).id, field(req, 'code'));
    await sendManagePage(res, { result: { source: 'checkin', message: CHECKIN_MESSAGES[outcome] } });
  });
}
