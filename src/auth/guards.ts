import type { RequestHandler, Response } from 'express';
import { sendForbidden } from '../web/respond.ts';
import { findSessionUser, readSessionToken } from './sessions.ts';
import type { Role, User } from './users.ts';

/** Carrega o usuário da sessão em `res.locals.user`. Deve vir antes das rotas. */
export const loadUser: RequestHandler = async (req, res, next) => {
  const token = readSessionToken(req);
  res.locals.user = token ? await findSessionUser(token) : null;
  next();
};

export function currentUser(res: Response): User | null {
  return (res.locals.user as User | null | undefined) ?? null;
}

/** Para rotas já protegidas por uma guarda. */
export function signedInUser(res: Response): User {
  const user = currentUser(res);
  if (!user) throw new Error('Rota sem guarda de autenticação');
  return user;
}

function requireRole(role: Role): RequestHandler {
  return (_req, res, next) => {
    const user = currentUser(res);
    if (!user) return res.redirect(303, '/entrar');
    if (user.role !== role) return sendForbidden(res);
    next();
  };
}

export const requireOrganizer = requireRole('organizer');
export const requireParticipant = requireRole('participant');
