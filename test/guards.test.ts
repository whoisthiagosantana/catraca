import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import express from 'express';
import { loadUser, requireParticipant } from '../src/auth/guards.ts';
import { close, listen } from '../src/listen.ts';
import { Client, useTestApp } from './helpers.ts';

// Servidor à parte para exercitar requireParticipant isoladamente.
let probe: Server;
// Registrado antes de useTestApp, para fechar antes do pool.
after(() => close(probe));
const app = useTestApp();
before(async () => {
  const server = express();
  server.get('/so-participante', loadUser, requireParticipant, (_req, res) => {
    res.send('dentro');
  });
  probe = await listen(server, 0, '127.0.0.1');
});

describe('guardas de papel', () => {
  test('visitante na área do organizador é levado a /entrar', async () => {
    const response = await app.web().get('/organizador');
    assert.equal(response.status, 303);
    assert.equal(response.location, '/entrar');
  });

  test('participante na área do organizador recebe 403', async () => {
    const carla = await app.loginAs('carla');
    assert.equal((await carla.get('/organizador')).status, 403);
  });

  test('organizador acessa a própria área', async () => {
    const alice = await app.loginAs('alice');
    assert.equal((await alice.get('/organizador')).status, 200);
  });

  test('requireParticipant: visitante 303, organizador 403, participante 200', async () => {
    const url = `http://127.0.0.1:${(probe.address() as AddressInfo).port}`;
    const as = async (who?: 'alice' | 'carla') => {
      const client = new Client(url);
      if (who) {
        for (const [name, value] of (await app.loginAs(who)).cookies) client.cookies.set(name, value);
      }
      return (await client.get('/so-participante')).status;
    };
    assert.equal(await as(), 303);
    assert.equal(await as('alice'), 403);
    assert.equal(await as('carla'), 200);
  });

  test('cookie desconhecido vale como visitante', async () => {
    const response = await app.web().get('/organizador', { headers: { cookie: 'catraca_session=inventado' } });
    assert.equal(response.status, 303);
  });
});
