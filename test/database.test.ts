import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { authenticate } from '../src/auth/users.ts';
import { query, withTx } from '../src/db.ts';
import { migrate } from '../src/migrate.ts';
import { seed, SEED_USERS } from '../src/seed.ts';
import { useDb } from './helpers.ts';

useDb();

describe('migrações, seed e transação', () => {
  test('migrar de novo, inclusive em paralelo, não reaplica nada', async () => {
    assert.deepEqual(await Promise.all([migrate(), migrate()]), [[], []]);
  });

  test('seed repetida não duplica nem altera as três contas', async () => {
    const list = async () => (await query('SELECT * FROM users ORDER BY email')).rows;
    const initial = await list();
    await seed();
    await seed();
    assert.deepEqual(await list(), initial);
    assert.deepEqual(
      initial.map((user) => [user.email, user.role]),
      [
        ['alice@catraca.test', 'organizer'],
        ['bruno@catraca.test', 'organizer'],
        ['carla@catraca.test', 'participant'],
      ],
    );
    for (const account of Object.values(SEED_USERS)) {
      assert.equal((await authenticate(account.email, account.password))?.role, account.role);
    }
  });

  test('withTx desfaz tudo quando a função falha', async () => {
    await assert.rejects(
      withTx(async (client) => {
        await client.query('DELETE FROM users');
        throw new Error('falhou');
      }),
      /falhou/,
    );
    assert.equal((await query('SELECT 1 FROM users')).rowCount, 3);
  });
});
