// R12: os seis números do painel, somando vitrine e API, com o preço pago em cada compra.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { query } from '../src/db.ts';
import { partnerPurchase } from './api-helpers.ts';
import { checkinMessage, managePath, panelOf, panelShowing } from './checkin-helpers.ts';
import { createEventAs, eventForm, markCancelled } from './event-helpers.ts';
import { useTestApp } from './helpers.ts';
import { answerGateway, buyAs, CARD, createTicket, publishedEvent } from './ticket-helpers.ts';

const app = useTestApp();

const empty = { confirmed: 0, pending: 0, checkins: 0, available: 0, revenue: 'R$ 0,00', refunded: 0 };

async function codeOfWebTicket(eventId: string): Promise<string> {
  const result = await query<{ code: string }>(`SELECT code FROM tickets WHERE event_id = $1 AND channel = 'web'`, [
    eventId,
  ]);
  assert.equal(result.rows.length, 1);
  return result.rows[0]!.code;
}

describe('painel', () => {
  test('evento sem ingressos, rascunho ou publicado: zeros e a lotação disponível', async () => {
    const alice = await app.loginAs('alice');
    const draft = await createEventAs(alice, { capacity: '7' });
    const published = await publishedEvent(app, { capacity: '4' });
    assert.deepEqual(await panelOf(alice, draft), panelShowing({ ...empty, available: 7 }));
    assert.deepEqual(await panelOf(alice, published), panelShowing({ ...empty, available: 4 }));
  });

  test('vitrine e API somados, receita pelo preço de cada compra, e o check-in', async () => {
    const id = await publishedEvent(app, { capacity: '3', price: '100,00' });
    const alice = await app.loginAs('alice');
    const carla = await app.loginAs('carla');
    assert.equal((await buyAs(carla, id)).status, 303);
    await partnerPurchase(app, id);
    await answerGateway();

    const edited = await alice.post(`${managePath(id)}/editar`, eventForm({ capacity: '3', price: '150,00' }));
    assert.equal(edited.status, 303, edited.text);
    await partnerPurchase(app, id, CARD.declined);
    await answerGateway();
    await partnerPurchase(app, id);
    await answerGateway();

    const sold = { ...empty, confirmed: 3, revenue: 'R$ 350,00' };
    assert.deepEqual(await panelOf(alice, id), panelShowing(sold));

    assert.equal(await checkinMessage(alice, id, await codeOfWebTicket(id)), 'Entrada liberada');
    assert.deepEqual(await panelOf(alice, id), panelShowing({ ...sold, checkins: 1 }));
  });

  test('a página que responde ao check-in já traz o painel atualizado', async () => {
    const id = await publishedEvent(app);
    const ticket = await createTicket({ eventId: id, status: 'confirmed' });
    const alice = await app.loginAs('alice');
    const response = await alice.post(`${managePath(id)}/checkin`, { code: ticket.code });
    assert.match(response.text, /<dd data-metric="checkins">1<\/dd>/);
  });

  test('pendente ocupa vaga sem entrar na receita; confirmado pelo gateway, entra', async () => {
    const id = await publishedEvent(app, { capacity: '2' });
    const purchase = await partnerPurchase(app, id, CARD.slowApproved);
    const alice = await app.loginAs('alice');
    assert.deepEqual(await panelOf(alice, id), panelShowing({ ...empty, pending: 1, available: 1 }));

    await answerGateway(purchase.ticketId);
    assert.deepEqual(
      await panelOf(alice, id),
      panelShowing({ ...empty, confirmed: 1, available: 1, revenue: 'R$ 100,00' }),
    );
  });

  test('evento cancelado: sem vagas, e o estornado não conta em check-ins nem receita', async () => {
    const id = await publishedEvent(app, { capacity: '5' });
    await createTicket({ eventId: id, status: 'refunded', checkedIn: true });
    await createTicket({ eventId: id, status: 'cancelled' });
    await markCancelled(id);
    const alice = await app.loginAs('alice');
    assert.deepEqual(await panelOf(alice, id), panelShowing({ ...empty, refunded: 1 }));
  });

  test('ingressos de outros eventos não entram', async () => {
    const id = await publishedEvent(app, { capacity: '2' });
    for (const organizer of ['alice', 'bruno'] as const) {
      const other = await publishedEvent(app, { capacity: '5' }, organizer);
      await createTicket({ eventId: other, status: 'confirmed', checkedIn: true });
      await createTicket({ eventId: other, status: 'pending' });
      await createTicket({ eventId: other, status: 'refunded' });
    }
    const alice = await app.loginAs('alice');
    assert.deepEqual(await panelOf(alice, id), panelShowing({ ...empty, available: 2 }));
  });

  test('a receita passa do limite de um inteiro de 32 bits', async () => {
    const id = await publishedEvent(app, { capacity: '2', price: '21474836,47' });
    await createTicket({ eventId: id, status: 'confirmed' });
    await createTicket({ eventId: id, status: 'confirmed' });
    const alice = await app.loginAs('alice');
    assert.deepEqual(
      await panelOf(alice, id),
      panelShowing({ ...empty, confirmed: 2, revenue: 'R$ 42.949.672,94' }),
    );
  });
});
