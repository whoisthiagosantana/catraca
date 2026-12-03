import { query } from '../db.ts';
import { newId } from '../ids.ts';
import { hashPassword, verifyPassword } from './password.ts';

export type Role = 'organizer' | 'participant';

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Devolve `null` quando o e-mail já está cadastrado (decidido pelo banco). */
export async function createUser(input: {
  name: string;
  email: string;
  password: string;
  role: Role;
}): Promise<User | null> {
  const passwordHash = await hashPassword(input.password);
  const result = await query<User>(
    `INSERT INTO users (id, name, email, password_hash, role)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (email) DO NOTHING
     RETURNING id, name, email, role`,
    [newId('usr'), input.name.trim(), normalizeEmail(input.email), passwordHash, input.role],
  );
  return result.rows[0] ?? null;
}

export async function authenticate(email: string, password: string): Promise<User | null> {
  const result = await query<User & { password_hash: string }>(
    'SELECT id, name, email, role, password_hash FROM users WHERE email = $1',
    [normalizeEmail(email)],
  );
  const row = result.rows[0];
  if (!row || !(await verifyPassword(password, row.password_hash))) return null;
  return { id: row.id, name: row.name, email: row.email, role: row.role };
}
