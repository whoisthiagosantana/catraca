import type { Response } from 'express';
import { currentUser } from '../auth/guards.ts';
import { html } from './html.ts';
import { layout } from './layout.ts';
import type { Page } from './layout.ts';

export function sendPage(res: Response, page: Page, status = 200): void {
  res.status(status).type('html').send(layout(page, currentUser(res)).toString());
}

export function sendMessage(res: Response, status: number, title: string, message: string): void {
  sendPage(res, { title, body: html`<h1>${title}</h1><p>${message}</p>` }, status);
}

export function sendForbidden(res: Response): void {
  sendMessage(res, 403, 'Acesso negado', 'Sua conta não tem acesso a esta página.');
}

/** Página genérica: serve também para o que existe mas não é do usuário. */
export function sendNotFound(res: Response): void {
  sendMessage(res, 404, 'Página não encontrada', 'O endereço informado não existe.');
}
