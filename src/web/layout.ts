import type { User } from '../auth/users.ts';
import { html } from './html.ts';
import type { Html } from './html.ts';

export interface Page {
  title: string;
  body: Html;
}

function navigation(user: User | null): Html {
  if (!user) {
    return html`<a href="/">Início</a> <a href="/entrar">Entrar</a> <a href="/cadastro">Criar conta</a>`;
  }
  return html`<a href="/">Início</a>
    ${user.role === 'organizer' && html`<a href="/organizador">Área do organizador</a>`}
    ${user.role === 'participant' && html`<a href="/meus-ingressos">Meus ingressos</a>`}
    <span data-testid="user-name">${user.name}</span>
    <form method="post" action="/sair"><button type="submit">Sair</button></form>`;
}

export function layout(page: Page, user: User | null): Html {
  return html`<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${page.title} · Catraca</title>
    <style>
      body { font-family: system-ui, sans-serif; max-width: 48rem; margin: 0 auto; padding: 1rem; line-height: 1.5; }
      nav { display: flex; gap: 1rem; align-items: center; flex-wrap: wrap; border-bottom: 1px solid #ccc; padding-bottom: .5rem; }
      nav form { margin: 0; }
      label { display: block; margin-bottom: .75rem; }
      input { display: block; padding: .35rem; }
      [role="alert"] { color: #a00; }
    </style>
  </head>
  <body>
    <header><nav>${navigation(user)}</nav></header>
    <main>
      ${page.body}
    </main>
  </body>
</html>
`;
}
