import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { query } from '../src/db.ts';
import { SEED_USERS } from '../src/seed.ts';
import { createEventAs, daysFromNow, eventForm, markCancelled, publishAs } from './event-helpers.ts';
import { useTestApp } from './helpers.ts';

const app = useTestApp();

const rows = async () => (await query('SELECT * FROM events ORDER BY id')).rows;

const FUTURE = 'A data de início precisa estar no futuro';
const CAPACITY = 'A lotação precisa ser um inteiro maior ou igual a 1';
const PRICE = 'O preço precisa ser maior que zero';
const EMPTY = 'Preencha todos os campos';

const invalidCases: [Record<string, string>, string][] = [
  [{ startsAt: daysFromNow(-1) }, FUTURE],
  [{ startsAt: '2999-02-30T10:00' }, FUTURE],
  [{ startsAt: 'amanhã' }, FUTURE],
  [{ capacity: '0' }, CAPACITY],
  [{ capacity: '1.5' }, CAPACITY],
  [{ capacity: '-3' }, CAPACITY],
  [{ price: '0' }, PRICE],
  [{ price: '-1' }, PRICE],
  [{ price: '1.234,56' }, PRICE],
  [{ name: '' }, EMPTY],
  [{ name: '   ' }, EMPTY],
  [{ venue: '' }, EMPTY],
  [{ startsAt: '' }, EMPTY],
  [{ capacity: '' }, EMPTY],
  [{ price: '' }, EMPTY],
  [{ name: 'n'.repeat(201) }, 'O nome pode ter no máximo 200 caracteres'],
  [{ venue: 'v'.repeat(8000) }, 'O local pode ter no máximo 200 caracteres'],
  [{ capacity: '2147483648' }, 'A lotação pode ser no máximo 2147483647'],
  [{ capacity: '9'.repeat(400) }, 'A lotação pode ser no máximo 2147483647'],
  [{ price: '21474836,48' }, 'O preço pode ser no máximo R$ 21.474.836,47'],
  [{ price: '9'.repeat(400) }, 'O preço pode ser no máximo R$ 21.474.836,47'],
];

describe('criação e edição', () => {
  test('o organizador cria um rascunho sob a própria conta e vê a gestão', async () => {
    const alice = await app.loginAs('alice');
    assert.equal((await alice.get('/organizador/eventos/novo')).status, 200);
    const id = await createEventAs(alice, { startsAt: '2999-05-20T21:30' });
    assert.match(id, /^evt_[0-9a-f]{24}$/);

    const { rows: stored } = await query(
      `SELECT u.email, e.capacity, e.price_cents, e.starts_at, e.published_at, e.cancelled_at
         FROM events e JOIN users u ON u.id = e.organizer_id WHERE e.id = $1`,
      [id],
    );
    assert.deepEqual(stored[0], {
      email: SEED_USERS.alice.email,
      capacity: 2,
      price_cents: 10000,
      starts_at: new Date('2999-05-21T00:30:00Z'),
      published_at: null,
      cancelled_at: null,
    });

    const page = await alice.get(`/organizador/eventos/${id}`);
    assert.equal(page.status, 200);
    for (const expected of ['Show no Bar', 'Bar do Zé', 'rascunho', 'R$ 100,00', '20/05/2999 21:30', '/publicar']) {
      assert.ok(page.text.includes(expected), expected);
    }
    assert.ok(page.text.includes('value="2999-05-20T21:30"'));
    const list = await alice.get('/organizador');
    assert.ok(list.text.includes(`href="/organizador/eventos/${id}"`));
    assert.ok(list.text.includes('rascunho'));
  });

  test('entradas inválidas na criação dão 422 com a mensagem e não criam nada', async () => {
    const alice = await app.loginAs('alice');
    for (const [override, message] of invalidCases) {
      const response = await alice.post('/organizador/eventos', eventForm(override));
      assert.equal(response.status, 422, JSON.stringify(override));
      assert.ok(response.text.includes(message), `${JSON.stringify(override)} → ${message}`);
    }
    assert.equal((await alice.post('/organizador/eventos')).status, 422);
    assert.equal((await rows()).length, 0);
  });

  test('entradas inválidas na edição dão 422 e preservam os dados', async () => {
    const alice = await app.loginAs('alice');
    const id = await createEventAs(alice);
    const initial = await rows();
    for (const [override, message] of invalidCases) {
      const response = await alice.post(`/organizador/eventos/${id}/editar`, eventForm(override));
      assert.equal(response.status, 422, JSON.stringify(override));
      assert.ok(response.text.includes(message), `${JSON.stringify(override)} → ${message}`);
    }
    assert.deepEqual(await rows(), initial);
  });

  test('valores no limite são aceitos', async () => {
    const alice = await app.loginAs('alice');
    await createEventAs(alice, {
      name: 'n'.repeat(200),
      venue: 'v'.repeat(200),
      capacity: '2147483647',
      price: '21474836.47',
    });
    assert.equal((await rows())[0].price_cents, 2147483647);
  });

  test('editar muda os dados na gestão e na vitrine', async () => {
    const alice = await app.loginAs('alice');
    const id = await createEventAs(alice);
    await publishAs(alice, id);
    const response = await alice.post(
      `/organizador/eventos/${id}/editar`,
      eventForm({ name: 'Oficina <b>', venue: 'Ateliê', capacity: '40', price: '1234.5' }),
    );
    assert.equal(response.status, 303);
    assert.equal(response.location, `/organizador/eventos/${id}`);
    const manage = (await alice.get(response.location!)).text;
    const home = (await app.web().get('/')).text;
    for (const page of [manage, home]) {
      assert.ok(page.includes('Oficina &lt;b&gt;'));
      assert.ok(page.includes('Ateliê'));
      assert.ok(page.includes('R$ 1.234,50'));
    }
    assert.ok(manage.includes('<dd data-field="capacity">40</dd>'));
    assert.ok(manage.includes('publicado'));
    assert.ok(!manage.includes('/publicar'));
  });
});

describe('publicação e vitrine', () => {
  test('rascunho fica fora; publicado aparece para o visitante; publicar de novo não muda nada', async () => {
    const alice = await app.loginAs('alice');
    const id = await createEventAs(alice);
    assert.ok(!(await app.web().get('/')).text.includes(id));

    await publishAs(alice, id);
    const home = (await app.web().get('/')).text;
    assert.ok(home.includes(`<article data-event-id="${id}">`));
    for (const expected of ['Show no Bar', 'Bar do Zé', 'R$ 100,00']) assert.ok(home.includes(expected), expected);

    const published = await rows();
    await publishAs(alice, id);
    assert.deepEqual(await rows(), published);
  });

  test('a vitrine ordena por data de início', async () => {
    const alice = await app.loginAs('alice');
    const later = await createEventAs(alice, { startsAt: daysFromNow(60) });
    const sooner = await createEventAs(alice, { startsAt: daysFromNow(10) });
    await publishAs(alice, later);
    await publishAs(alice, sooner);
    const home = (await app.web().get('/')).text;
    assert.ok(home.indexOf(sooner) < home.indexOf(later));
  });

  test('evento cancelado sai da vitrine, não edita nem publica', async () => {
    const alice = await app.loginAs('alice');
    for (const publish of [true, false]) {
      const id = await createEventAs(alice);
      if (publish) await publishAs(alice, id);
      await markCancelled(id);
      const initial = await rows();

      assert.ok(!(await app.web().get('/')).text.includes(id));
      const manage = await alice.get(`/organizador/eventos/${id}`);
      assert.equal(manage.status, 200);
      assert.ok(manage.text.includes('cancelado'));
      assert.ok(!manage.text.includes('/editar'));
      assert.ok(!manage.text.includes('/publicar'));
      assert.ok((await alice.get('/organizador')).text.includes('cancelado'));

      for (const response of [
        await alice.post(`/organizador/eventos/${id}/editar`, eventForm({ name: 'Outro' })),
        await alice.post(`/organizador/eventos/${id}/editar`, {}),
        await alice.post(`/organizador/eventos/${id}/publicar`),
      ]) {
        assert.equal(response.status, 409);
        assert.ok(response.text.includes('Evento cancelado não pode ser alterado'));
      }
      assert.deepEqual(await rows(), initial);
    }
  });
});

describe('acesso (R13)', () => {
  const targets = (id: string) => [
    { method: 'GET', path: `/organizador/eventos/${id}` },
    { method: 'POST', path: `/organizador/eventos/${id}/editar` },
    { method: 'POST', path: `/organizador/eventos/${id}/publicar` },
  ];

  const secrets = ['Segredo da Alice', 'Porão Oculto', '4321', '987,65'];

  async function aliceEvent(): Promise<string> {
    const alice = await app.loginAs('alice');
    return createEventAs(alice, { name: 'Segredo da Alice', venue: 'Porão Oculto', capacity: '4321', price: '987,65' });
  }

  function assertNoLeak(text: string): void {
    for (const secret of secrets) assert.ok(!text.includes(secret), secret);
  }

  test('outro organizador não lista, e recebe 404 sem dados em URL direta e POST', async () => {
    const id = await aliceEvent();
    const initial = await rows();
    const bruno = await app.loginAs('bruno');
    const list = (await bruno.get('/organizador')).text;
    assert.ok(!list.includes(id));
    assertNoLeak(list);
    for (const { method, path } of targets(id)) {
      const response = await bruno.request(path, { method, form: method === 'POST' ? eventForm() : undefined });
      assert.equal(response.status, 404, `${method} ${path}`);
      assertNoLeak(response.text);
    }
    assert.deepEqual(await rows(), initial);
  });

  test('participante recebe 403 e visitante vai para /entrar, sem criar nem mudar nada', async () => {
    const id = await aliceEvent();
    const initial = await rows();
    const carla = await app.loginAs('carla');
    const all = [
      { method: 'GET', path: '/organizador' },
      { method: 'GET', path: '/organizador/eventos/novo' },
      { method: 'POST', path: '/organizador/eventos' },
      ...targets(id),
    ];
    for (const { method, path } of all) {
      const form = method === 'POST' ? eventForm() : undefined;
      const asParticipant = await carla.request(path, { method, form });
      assert.equal(asParticipant.status, 403, `${method} ${path}`);
      assertNoLeak(asParticipant.text);
      const asVisitor = await app.web().request(path, { method, form });
      assert.equal(asVisitor.status, 303, `${method} ${path}`);
      assert.equal(asVisitor.location, '/entrar');
      assertNoLeak(asVisitor.text);
    }
    assert.deepEqual(await rows(), initial);
  });

  test('id inexistente ou malformado dá 404', async () => {
    const alice = await app.loginAs('alice');
    for (const id of ['evt_000000000000000000000000', 'qualquer', 'evt_%00']) {
      for (const { method, path } of targets(id)) {
        assert.equal((await alice.request(path, { method })).status, 404, `${method} ${path}`);
      }
    }
  });
});
