// Seção "cancelamento" da página de gestão. Ponto de extensão: ver `ManageSection` em `page.ts`.
import type { Router } from 'express';
import { html } from '../html.ts';
import type { Html } from '../html.ts';
import type { ManageContext } from './page.ts';

export async function section(_ctx: ManageContext): Promise<Html> {
  return html``;
}

export function routes(_router: Router): void {}
