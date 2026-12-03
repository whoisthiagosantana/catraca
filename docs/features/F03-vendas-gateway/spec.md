# F03 — Vendas e gateway: spec

## Dados (`migrations/003_ingressos.sql`)
- `tickets(id text 'tkt_…', event_id → events, user_id → users null, buyer_email, code text unique, channel 'web'|'partner', price_cents int, status text check in (pending, confirmed, declined, cancelled, refunded), checked_in_at timestamptz null, created_at)`; índice em `(event_id, status)`.
- `gateway_charges(ticket_id pk → tickets, approve boolean, respond_at timestamptz, delivered_at timestamptz null)`: o lado do gateway simulado. O número do cartão **não é gravado**.
- Código: 8 caracteres de um alfabeto sem ambíguos (sem 0/O/1/I), gerado com `crypto`, único pelo banco (nova tentativa em colisão).

## R07 sob concorrência (decisão)
`purchaseTicket` roda em `withTx`:
1. `lockEvent` (`SELECT … FOR UPDATE` na linha do evento);
2. verifica publicado e não cancelado;
3. **em comando separado, depois da trava**, conta `pending + confirmed` (no READ COMMITTED cada comando tira um snapshot novo, então a contagem enxerga o que a transação anterior comitou);
4. se `ocupadas >= lotação` → `sold_out`; senão insere o ingresso (preço copiado do evento travado) e a cobrança.

Compras do mesmo evento são serializadas pelo banco; eventos diferentes não se bloqueiam. Nada de contador ou mutex em memória. A edição (F02) usa a mesma trava, então reduzir lotação não corre contra compra.

## Serviços (`src/domain/`)
- `occupancy.ts`: `occupiedSeats(client, eventId)` real e `availableSeats(event, occupied)` (0 se cancelado, nunca negativo).
- `sales.ts`: `purchaseTicket({eventId, userId?, buyerEmail, cardNumber, channel})` → `{ok:true,ticket}` ou `{ok:false,error:'invalid_card'|'event_not_available'|'sold_out'}`; `getTicket(id)`; `listTicketsOfUser(userId)`; `listOnSaleWithSeats()`.
- `gateway.ts`: `decide(cardNumber)` → `{approve, delayMs}`: aprovado para finais 0001 e 0003; atraso sorteado em 2000–4500 ms (0001, 0002, outros) ou 30500–39000 ms (0003, 0004), com folga dentro das faixas do brief. Só com `APP_ENV=test` a variável `GATEWAY_TEST_DELAY_MS` substitui o atraso; fora disso é ignorada.
- `gateway-worker.ts`: a cada 200 ms entrega cobranças vencidas e não entregues, uma transação por cobrança: `lockEvent`, depois `UPDATE tickets SET status = … WHERE id = $1 AND status = 'pending'`, e marca `delivered_at`. **A atualização condicional garante que resposta tardia não altere ingresso que já saiu de pendente.** Como a cobrança está no banco, reiniciar o app não perde respostas. Ordem de travas em todo o sistema: evento, depois ingressos.
- Resposta assíncrona: a compra só grava e responde; quem muda o status é o worker, iniciado em `main.ts` (e controlável nos testes).

## Web
| Rota | Comportamento |
|---|---|
| `GET /` | para cada evento: vagas disponíveis; se 0, texto `Ingressos esgotados` no lugar da compra; senão, para participante, formulário `POST /eventos/:id/comprar` com `cardNumber`; visitante vê link para entrar. |
| `POST /eventos/:id/comprar` | participante: ok → 303 `/meus-ingressos`; sem vaga → 409 com `Ingressos esgotados`; cartão fora de 16 dígitos → 422 `Número do cartão inválido`; evento indisponível → 404. Visitante → 303 `/entrar`; organizador → 403. |
| `GET /meus-ingressos` | só participante; um elemento `data-ticket-id` por ingresso, com nome do evento, rótulo do status (`data-field="status"`) e código (`data-field="code"`). |

Gestão: sem mudança visual além do que a edição já recusa; a recusa de lotação usa a mensagem `A lotação não pode ficar menor que as vagas ocupadas` (422).
