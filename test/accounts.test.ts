import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { describe, test } from 'node:test';
import { query } from '../src/db.ts';
import { SEED_USERS } from '../src/seed.ts';
import { useTestApp } from './helpers.ts';

const app = useTestApp();

const dora = { name: 'Dora Nova', email: 'dora@example.com', password: 'segredo1' };

/** Texto que não comprime, como o que estoura o índice único do banco. */
const randomText = (length: number) => randomBytes(length).toString('hex').slice(0, length);

describe('cadastro, entrada e saída', () => {
  test('healthz responde 200 na web e na API; rotas desconhecidas dão 404', async () => {
    assert.equal((await app.web().get('/healthz')).status, 200);
    assert.equal((await app.api().get('/healthz')).status, 200);
    assert.equal((await app.web().get('/')).status, 200);
    assert.equal((await app.web().get('/nada')).status, 404);
    const missing = await app.api().get('/nada');
    assert.equal(missing.status, 404);
    assert.deepEqual(missing.json(), { error: 'not_found' });
  });

  for (const [key, account] of Object.entries(SEED_USERS)) {
    test(`conta da seed ${key} entra e vai para a página do papel`, async () => {
      const client = app.web();
      const response = await client.post('/entrar', { email: account.email, password: account.password });
      assert.equal(response.status, 303);
      assert.equal(response.location, account.role === 'organizer' ? '/organizador' : '/');
      const cookie = response.headers.getSetCookie().join('\n');
      assert.match(cookie, /^catraca_session=[\w-]{43};/);
      assert.match(cookie, /HttpOnly/);
      assert.match(cookie, /SameSite=Lax/);
      assert.ok((await client.get(response.location!)).text.includes(account.name));
    });
  }

  test('cadastro cria participante autenticado; sair invalida o cookie; entrar volta a funcionar', async () => {
    const client = app.web();
    const created = await client.post('/cadastro', dora);
    assert.equal(created.status, 303);
    assert.equal(created.location, '/');
    assert.ok((await client.get('/')).text.includes(dora.name));
    const { rows } = await query('SELECT role, password_hash FROM users WHERE email = $1', [dora.email]);
    assert.equal(rows[0].role, 'participant');
    assert.ok(!rows[0].password_hash.includes(dora.password));

    const oldToken = client.cookies.get('catraca_session')!;
    assert.equal((await client.post('/sair')).status, 303);
    assert.equal(client.cookies.has('catraca_session'), false);
    const replay = await app.web().get('/', { headers: { cookie: `catraca_session=${oldToken}` } });
    assert.ok(!replay.text.includes(dora.name));

    const back = await client.post('/entrar', { email: 'DORA@Example.com', password: dora.password });
    assert.equal(back.status, 303);
    assert.ok((await client.get('/')).text.includes(dora.name));
  });

  test('e-mail repetido, mesmo com outra caixa, é recusado com 422', async () => {
    const response = await app.web().post('/cadastro', { ...dora, email: ' Carla@CATRACA.test ' });
    assert.equal(response.status, 422);
    assert.ok(response.text.includes('E-mail já cadastrado'));
    assert.deepEqual(response.headers.getSetCookie(), []);
  });

  test('cadastros simultâneos com o mesmo e-mail criam uma conta só', async () => {
    const responses = await Promise.all([1, 2, 3, 4, 5].map(() => app.web().post('/cadastro', dora)));
    assert.deepEqual(responses.map((r) => r.status).sort(), [303, 422, 422, 422, 422]);
  });

  test('cadastro inválido é recusado com 422 e não cria conta', async () => {
    const invalid = [
      { ...dora, name: '   ' },
      { ...dora, email: 'sem-arroba' },
      { ...dora, password: '12345' },
      {},
    ];
    for (const form of invalid) {
      assert.equal((await app.web().post('/cadastro', form)).status, 422, JSON.stringify(form));
    }
    assert.equal((await query('SELECT 1 FROM users')).rowCount, 3);
  });

  test('texto grande demais no cadastro é erro de validação, não 500', async () => {
    const cases: [Record<string, string>, string][] = [
      [{ email: `${randomText(8000)}@example.com` }, 'O e-mail pode ter no máximo 254 caracteres'],
      [{ name: 'n'.repeat(201) }, 'O nome pode ter no máximo 200 caracteres'],
      [{ password: 's'.repeat(201) }, 'A senha pode ter no máximo 200 caracteres'],
    ];
    for (const [override, message] of cases) {
      const response = await app.web().post('/cadastro', { ...dora, ...override });
      assert.equal(response.status, 422, message);
      assert.ok(response.text.includes(message), message);
    }
    assert.equal((await query('SELECT 1 FROM users')).rowCount, 3);

    const unknown = await app.web().post('/entrar', { email: `${randomText(8000)}@example.com`, password: 'x' });
    assert.equal(unknown.status, 401);
  });

  test('senha errada e e-mail desconhecido recebem 401 sem sessão', async () => {
    for (const form of [
      { email: SEED_USERS.carla.email, password: 'errada' },
      { email: 'ninguem@catraca.test', password: 'carla123' },
    ]) {
      const response = await app.web().post('/entrar', form);
      assert.equal(response.status, 401);
      assert.ok(response.text.includes('E-mail ou senha inválidos'));
      assert.deepEqual(response.headers.getSetCookie(), []);
    }
  });

  test('byte nulo em campos de formulário é descartado, sem erro 500', async () => {
    const onlyNull = await app.web().post('/cadastro', { ...dora, name: '\0' });
    assert.equal(onlyNull.status, 422);
    assert.ok(onlyNull.text.includes('Informe o nome'));

    const client = app.web();
    const created = await client.post('/cadastro', { ...dora, name: 'Do\0ra', email: 'dora\0@example.com' });
    assert.equal(created.status, 303);
    const { rows } = await query('SELECT name FROM users WHERE email = $1', [dora.email]);
    assert.equal(rows[0].name, 'Dora');

    const unknown = await app.web().post('/entrar', { email: 'ninguem\0@catraca.test', password: 'x' });
    assert.equal(unknown.status, 401);
    assert.ok(!unknown.text.includes('\0'));
  });

  test('nome com marcação aparece escapado na página autenticada', async () => {
    const client = app.web();
    await client.post('/cadastro', { ...dora, name: '<script>alert(1)</script>' });
    const page = await client.get('/');
    assert.ok(!page.text.includes('<script>alert(1)'));
    assert.ok(page.text.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  });
});
