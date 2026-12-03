// A API de parceiros junto do resto do produto: rajada de compras, vitrine, gestão e gateway.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { answer, partnerBuy, partnerEvent, partnerPurchase, partnerTicket } from './api-helpers.ts';
import { createEventAs, publishAs } from './event-helpers.ts';
import { useTestApp } from './helpers.ts';
import { answerGateway, buyAs, CARD, countOccupying, publishedEvent } from './ticket-helpers.ts';

const app = useTestApp();

const CAPACITY = 5;
const BUYERS = 30;

describe('rajadas pela API', () => {
  test('cinco rodadas, cada uma em evento novo: 5 com 202 e 25 com 409', async () => {
    const alice = await app.loginAs('alice');
    for (let round = 1; round <= 5; round++) {
      const id = await createEventAs(alice, { capacity: String(CAPACITY) });
      await publishAs(alice, id);
      const responses = await Promise.all(Array.from({ length: BUYERS }, () => partnerBuy(app, id)));
      assert.deepEqual(
        responses.map((response) => response.status).sort(),
        [...Array(CAPACITY).fill(202), ...Array(BUYERS - CAPACITY).fill(409)],
        `rodada ${round}`,
      );
      for (const response of responses.filter((r) => r.status === 409)) {
        assert.deepEqual(answer(response).body, { error: 'sold_out' });
      }
      const codes = responses.filter((r) => r.status === 202).map((r) => r.json().code);
      assert.equal(new Set(codes).size, CAPACITY, `rodada ${round}: códigos únicos`);
      assert.equal(await countOccupying(id), CAPACITY, `rodada ${round}: ocupadas no banco`);
      assert.equal((await partnerEvent(app, id))!.availableSeats, 0);
    }
  });
});

describe('API e produto', () => {
  test('lotar pela API esgota o evento na vitrine', async () => {
    const id = await publishedEvent(app, { capacity: '1' });
    const carla = await app.loginAs('carla');
    assert.ok(!(await carla.get('/')).text.includes('Ingressos esgotados'));

    await partnerPurchase(app, id);
    assert.equal((await partnerEvent(app, id))!.availableSeats, 0);
    assert.ok((await carla.get('/')).text.includes('Ingressos esgotados'));
    assert.equal((await buyAs(carla, id)).status, 409);
  });

  test('ingresso comprado na vitrine é consultável pela API', async () => {
    const id = await publishedEvent(app);
    const carla = await app.loginAs('carla');
    assert.equal((await buyAs(carla, id)).status, 303);
    const page = (await carla.get('/meus-ingressos')).text;
    const ticketId = /data-ticket-id="([^"]+)"/.exec(page)![1]!;
    const code = /data-field="code">([^<]+)</.exec(page)![1]!;
    assert.deepEqual(await partnerTicket(app, ticketId), {
      ticketId,
      code,
      eventId: id,
      status: 'pending',
      checkedIn: false,
    });
  });

  test('a resposta do gateway aparece na consulta e a recusa libera a vaga', async () => {
    const id = await publishedEvent(app, { capacity: '2' });
    const declined = await partnerPurchase(app, id, CARD.slowDeclined);
    const approved = await partnerPurchase(app, id, CARD.approved);
    assert.equal((await partnerEvent(app, id))!.availableSeats, 0);

    await answerGateway();
    assert.equal((await partnerTicket(app, declined.ticketId)).status, 'declined');
    assert.equal((await partnerTicket(app, approved.ticketId)).status, 'confirmed');
    assert.equal((await partnerEvent(app, id))!.availableSeats, 1);
  });

  test('edição na gestão aparece na listagem', async () => {
    const alice = await app.loginAs('alice');
    const id = await createEventAs(alice);
    await publishAs(alice, id);
    const edited = await alice.post(`/organizador/eventos/${id}/editar`, {
      name: 'Novo nome',
      startsAt: '2099-12-31T23:59',
      venue: 'Outro lugar',
      capacity: '9',
      price: '12,34',
    });
    assert.equal(edited.status, 303, edited.text);
    assert.deepEqual(await partnerEvent(app, id), {
      id,
      name: 'Novo nome',
      startsAt: '2099-12-31T23:59:00-03:00',
      priceCents: 1234,
      availableSeats: 9,
    });
  });
});
