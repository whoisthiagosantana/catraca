import { hashPassword } from './auth/password.ts';
import type { Role } from './auth/users.ts';
import { query } from './db.ts';
import { newId } from './ids.ts';

interface SeedUser {
  role: Role;
  name: string;
  email: string;
  password: string;
}

/** Contas locais, documentadas no README. */
export const SEED_USERS = {
  alice: { role: 'organizer', name: 'Organizadora Alice', email: 'alice@catraca.test', password: 'alice123' },
  bruno: { role: 'organizer', name: 'Organizador Bruno', email: 'bruno@catraca.test', password: 'bruno123' },
  carla: { role: 'participant', name: 'Participante Carla', email: 'carla@catraca.test', password: 'carla123' },
} satisfies Record<string, SeedUser>;

/** Idempotente: contas já existentes ficam como estão. */
export async function seed(): Promise<void> {
  for (const user of Object.values(SEED_USERS)) {
    await query(
      `INSERT INTO users (id, name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email) DO NOTHING`,
      [newId('usr'), user.name, user.email, await hashPassword(user.password), user.role],
    );
  }
}
