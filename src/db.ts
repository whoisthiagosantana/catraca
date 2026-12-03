import pg from 'pg';
import type { PoolClient, QueryResult, QueryResultRow } from 'pg';
import { config } from './config.ts';

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });

// Sem este tratador, a queda de uma conexão ociosa encerraria o processo.
pool.on('error', (error) => console.error('Erro em conexão ociosa do banco:', error.message));

/** Algo que executa SQL: o pool ou o cliente de uma transação. */
export type Db = Pick<PoolClient, 'query'>;

export function query<Row extends QueryResultRow = any>(
  text: string,
  params: unknown[] = [],
): Promise<QueryResult<Row>> {
  return pool.query<Row>(text, params);
}

/** Executa `fn` em uma transação (READ COMMITTED): commit no retorno, rollback no erro. */
export async function withTx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {
      broken = true;
    });
    throw error;
  } finally {
    client.release(broken);
  }
}
