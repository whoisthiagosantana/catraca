// Apoio dos testes: banco real (o descartável de compose.gates.yaml), web e API em portas
// efêmeras e cliente HTTP com cookies. Os arquivos de teste rodam um de cada vez
// (--test-concurrency=1), pois compartilham o banco.
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach } from 'node:test';
import { createApiApp } from '../src/api/app.ts';
import { config } from '../src/config.ts';
import { pool, query } from '../src/db.ts';
import { close, listen } from '../src/listen.ts';
import { migrate } from '../src/migrate.ts';
import { seed, SEED_USERS } from '../src/seed.ts';
import { createWebApp } from '../src/web/app.ts';

/** Apaga os dados de todas as tabelas (inclusive as de migrações futuras) e refaz a seed. */
export async function resetDb(): Promise<void> {
  assert.equal(config.appEnv, 'test', 'resetDb só pode rodar com APP_ENV=test');
  const tables = await query<{ name: string }>(
    `SELECT quote_ident(tablename) AS name FROM pg_tables
      WHERE schemaname = 'public' AND tablename <> 'schema_migrations'`,
  );
  await query(`TRUNCATE ${tables.rows.map((row) => row.name).join(', ')} RESTART IDENTITY CASCADE`);
  await seed();
}

/**
 * Chamar uma vez, no topo do arquivo de teste: migra o banco, limpa antes de cada teste e fecha
 * o pool no fim. Para testes só de domínio; os de HTTP usam `useTestApp`.
 */
export function useDb(): void {
  before(async () => {
    await migrate();
  });
  beforeEach(resetDb);
  after(async () => {
    await pool.end();
  });
}

export interface TestResponse {
  status: number;
  headers: Headers;
  location: string | null;
  text: string;
  json(): any;
}

export interface RequestOptions {
  method?: string;
  headers?: Record<string, string>;
  /** Corpo de formulário (application/x-www-form-urlencoded). */
  form?: Record<string, string>;
  /** Corpo JSON. */
  json?: unknown;
  /** Corpo cru; informe o content-type em `headers`. */
  body?: string;
}

/** Cliente HTTP que guarda cookies e não segue redirecionamentos. */
export class Client {
  readonly baseUrl: string;
  readonly cookies = new Map<string, string>();

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  async request(path: string, options: RequestOptions = {}): Promise<TestResponse> {
    const headers = new Headers(options.headers);
    if (this.cookies.size) {
      headers.set('cookie', [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '));
    }
    let body: string | URLSearchParams | undefined = options.body;
    if (options.form) body = new URLSearchParams(options.form);
    if (options.json !== undefined) {
      body = JSON.stringify(options.json);
      headers.set('content-type', 'application/json');
    }
    const response = await fetch(new URL(path, this.baseUrl), {
      method: options.method ?? 'GET',
      headers,
      body,
      redirect: 'manual',
    });
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0]!;
      const separator = pair.indexOf('=');
      const name = pair.slice(0, separator);
      const value = pair.slice(separator + 1);
      if (value) this.cookies.set(name, value);
      else this.cookies.delete(name);
    }
    const text = await response.text();
    return {
      status: response.status,
      headers: response.headers,
      location: response.headers.get('location'),
      text,
      json: () => JSON.parse(text),
    };
  }

  get(path: string, options: RequestOptions = {}): Promise<TestResponse> {
    return this.request(path, options);
  }

  post(path: string, form: Record<string, string> = {}): Promise<TestResponse> {
    return this.request(path, { method: 'POST', form });
  }
}

export interface TestApp {
  /** Visitante novo (sem cookies) no servidor web. */
  web(): Client;
  /** Cliente novo no servidor da API de parceiros. */
  api(): Client;
  /** Cliente web já autenticado como uma conta da seed. */
  loginAs(who: keyof typeof SEED_USERS): Promise<Client>;
}

function urlOf(server: Server): string {
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** Chamar uma vez, no topo do arquivo de teste: o banco de `useDb` mais web e API no ar. */
export function useTestApp(): TestApp {
  let webServer: Server;
  let apiServer: Server;
  before(async () => {
    webServer = await listen(createWebApp(), 0, '127.0.0.1');
    apiServer = await listen(createApiApp(), 0, '127.0.0.1');
  });
  // Registrado antes de useDb para os servidores fecharem antes do pool.
  after(async () => {
    await Promise.all([close(webServer), close(apiServer)]);
  });
  useDb();

  const web = () => new Client(urlOf(webServer));
  return {
    web,
    api: () => new Client(urlOf(apiServer)),
    async loginAs(who) {
      const client = web();
      const { email, password } = SEED_USERS[who];
      const response = await client.post('/entrar', { email, password });
      assert.equal(response.status, 303, `login de ${who}`);
      return client;
    },
  };
}
