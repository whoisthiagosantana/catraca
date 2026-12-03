import { Router } from 'express';
import { clearSessionCookie, deleteSession, startSession } from '../../auth/sessions.ts';
import { authenticate, createUser, normalizeEmail } from '../../auth/users.ts';
import { MAX_EMAIL, MAX_PASSWORD, MAX_TEXT } from '../../domain/limits.ts';
import { field } from '../form.ts';
import { html } from '../html.ts';
import type { Page } from '../layout.ts';
import { sendPage } from '../respond.ts';

const MIN_PASSWORD = 6;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function signUpPage(values: { name: string; email: string }, error?: string): Page {
  return {
    title: 'Criar conta',
    body: html`<h1>Criar conta</h1>
      ${error && html`<p role="alert">${error}</p>`}
      <form method="post" action="/cadastro">
        <label>Nome <input name="name" value="${values.name}" maxlength="${MAX_TEXT}" required></label>
        <label>E-mail <input name="email" type="email" value="${values.email}" maxlength="${MAX_EMAIL}" required></label>
        <label>Senha <input name="password" type="password" minlength="${MIN_PASSWORD}" maxlength="${MAX_PASSWORD}" required></label>
        <button type="submit">Criar conta</button>
      </form>`,
  };
}

function signInPage(email: string, error?: string): Page {
  return {
    title: 'Entrar',
    body: html`<h1>Entrar</h1>
      ${error && html`<p role="alert">${error}</p>`}
      <form method="post" action="/entrar">
        <label>E-mail <input name="email" type="email" value="${email}" required></label>
        <label>Senha <input name="password" type="password" required></label>
        <button type="submit">Entrar</button>
      </form>
      <p><a href="/cadastro">Criar conta de participante</a></p>`,
  };
}

function signUpError(name: string, email: string, password: string): string | null {
  if (!name) return 'Informe o nome';
  if (name.length > MAX_TEXT) return `O nome pode ter no máximo ${MAX_TEXT} caracteres`;
  // Antes do padrão: texto enorme nem chega à expressão regular.
  if (email.length > MAX_EMAIL) return `O e-mail pode ter no máximo ${MAX_EMAIL} caracteres`;
  if (!EMAIL_PATTERN.test(email)) return 'Informe um e-mail válido';
  if (password.length < MIN_PASSWORD) return `A senha precisa ter pelo menos ${MIN_PASSWORD} caracteres`;
  if (password.length > MAX_PASSWORD) return `A senha pode ter no máximo ${MAX_PASSWORD} caracteres`;
  return null;
}

export function accountRouter(): Router {
  const router = Router();

  router.get('/cadastro', (_req, res) => sendPage(res, signUpPage({ name: '', email: '' })));

  router.post('/cadastro', async (req, res) => {
    const name = field(req, 'name').trim();
    const email = normalizeEmail(field(req, 'email'));
    const password = field(req, 'password');
    const invalid = signUpError(name, email, password);
    if (invalid) return sendPage(res, signUpPage({ name, email }, invalid), 422);

    const user = await createUser({ name, email, password, role: 'participant' });
    if (!user) return sendPage(res, signUpPage({ name, email }, 'E-mail já cadastrado'), 422);

    await deleteSession(req);
    await startSession(res, user.id);
    res.redirect(303, '/');
  });

  router.get('/entrar', (_req, res) => sendPage(res, signInPage('')));

  router.post('/entrar', async (req, res) => {
    const email = field(req, 'email');
    const user = await authenticate(email, field(req, 'password'));
    if (!user) return sendPage(res, signInPage(email, 'E-mail ou senha inválidos'), 401);

    await deleteSession(req);
    await startSession(res, user.id);
    res.redirect(303, user.role === 'organizer' ? '/organizador' : '/');
  });

  router.post('/sair', async (req, res) => {
    await deleteSession(req);
    clearSessionCookie(res);
    res.redirect(303, '/');
  });

  return router;
}
