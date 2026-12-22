// Seção "painel" da página de gestão. Ponto de extensão: ver `ManageSection` em `page.ts`.
import type { Router } from 'express';
import { pool } from '../../db.ts';
import { formatMoney } from '../../domain/money.ts';
import { eventPanel } from '../../domain/panel.ts';
import type { PanelNumbers } from '../../domain/panel.ts';
import { html } from '../html.ts';
import type { Html } from '../html.ts';
import type { ManageContext } from './page.ts';

/** Na ordem em que aparecem. */
const labels: Record<keyof PanelNumbers, string> = {
  confirmed: 'Confirmados',
  pending: 'Pendentes',
  checkins: 'Check-ins',
  available: 'Vagas disponíveis',
  revenue: 'Receita',
  refunded: 'Estornados',
};

export async function section(ctx: ManageContext): Promise<Html> {
  const numbers = await eventPanel(pool, ctx.event);
  const metrics = (Object.keys(labels) as (keyof PanelNumbers)[]).map(
    (metric) => html`<dt>${labels[metric]}</dt>
      <dd data-metric="${metric}">${metric === 'revenue' ? formatMoney(numbers[metric]) : numbers[metric]}</dd>`,
  );
  return html`<h2>Painel</h2>
    <dl>${metrics}</dl>`;
}

export function routes(_router: Router): void {}
