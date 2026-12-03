import { readdir, readFile } from 'node:fs/promises';
import { pool } from './db.ts';

const directory = new URL('../migrations/', import.meta.url);
const LOCK_KEY = 'catraca:migrations';

/** Aplica, em ordem de nome, as migrações ainda não registradas em schema_migrations. */
export async function migrate(): Promise<string[]> {
  const files = (await readdir(directory)).filter((name) => name.endsWith('.sql')).sort();
  const client = await pool.connect();
  const applied: string[] = [];
  try {
    await client.query('SELECT pg_advisory_lock(hashtext($1))', [LOCK_KEY]);
    await client.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         name text PRIMARY KEY,
         applied_at timestamptz NOT NULL DEFAULT now()
       )`,
    );
    const done = await client.query<{ name: string }>('SELECT name FROM schema_migrations');
    const known = new Set(done.rows.map((row) => row.name));
    for (const name of files) {
      if (known.has(name)) continue;
      const sql = await readFile(new URL(name, directory), 'utf8');
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`Falha na migração ${name}`, { cause: error });
      }
      applied.push(name);
    }
    return applied;
  } finally {
    // Destruir a conexão libera a trava consultiva mesmo após erro.
    client.release(true);
  }
}
