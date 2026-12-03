import { randomBytes } from 'node:crypto';
import type { CookieOptions, Request, Response } from 'express';
import { query } from '../db.ts';
import type { User } from './users.ts';

export const SESSION_COOKIE = 'catraca_session';

const cookieOptions: CookieOptions = { httpOnly: true, sameSite: 'lax', path: '/' };

export function readSessionToken(req: Request): string | null {
  for (const pair of (req.headers.cookie ?? '').split(';')) {
    const separator = pair.indexOf('=');
    if (separator < 0) continue;
    if (pair.slice(0, separator).trim() === SESSION_COOKIE) {
      return pair.slice(separator + 1).trim() || null;
    }
  }
  return null;
}

/** Cria a sessão no banco e grava o cookie na resposta. */
export async function startSession(res: Response, userId: string): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  await query('INSERT INTO sessions (token, user_id) VALUES ($1, $2)', [token, userId]);
  res.cookie(SESSION_COOKIE, token, cookieOptions);
}

/** Apaga a sessão do cookie recebido, se houver. */
export async function deleteSession(req: Request): Promise<void> {
  const token = readSessionToken(req);
  if (token) await query('DELETE FROM sessions WHERE token = $1', [token]);
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, cookieOptions);
}

export async function findSessionUser(token: string): Promise<User | null> {
  const result = await query<User>(
    `SELECT u.id, u.name, u.email, u.role
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token = $1`,
    [token],
  );
  return result.rows[0] ?? null;
}
