# F02 — Eventos do organizador: spec

## Dados (`migrations/002_eventos.sql`)
`events(id text pk 'evt_…', organizer_id → users, name, venue, starts_at timestamptz, capacity int check ≥ 1, price_cents int check > 0, published_at timestamptz null, cancelled_at timestamptz null, created_at)`.
Estado derivado: cancelado se `cancelled_at`; senão publicado se `published_at`; senão rascunho. A coluna `cancelled_at` nasce aqui; só F06 a preenche.

## Domínio (`src/domain/events.ts`)
- `lockEvent(client, id)`: `SELECT … FOR UPDATE` na linha do evento. **Toda escrita que dependa do estado ou da lotação de um evento começa por esta trava, dentro de `withTx`.**
- `createEvent`, `updateEvent` (trava; recusa cancelado; revalida R01; chama `occupiedSeats(client, eventId)` de `src/domain/occupancy.ts` e recusa lotação menor), `publishEvent` (trava; recusa cancelado), `getOwnedEvent(id, organizerId)`, `listOwnedEvents`, `listEventsOnSale()` (publicados e não cancelados, por data).
- `src/domain/occupancy.ts`: nesta feature devolve 0; F03 implementa a contagem real.
- `src/domain/time.ts`: horário de Brasília fixo (UTC−03:00). Entrada `datetime-local` (`YYYY-MM-DDTHH:MM`); saída ISO `YYYY-MM-DDTHH:MM:SS-03:00`.
- `src/domain/money.ts`: aceita `100`, `100,00`, `100.00` (até 2 casas, sem separador de milhar), guarda centavos; formata `R$ 100,00` (`R$ 1.234,56`).

## Rotas web
| Rota | Comportamento |
|---|---|
| `GET /` | vitrine: um `<article data-event-id="…">` por evento à venda, com nome, data, local, preço. Visitante vê. |
| `GET /organizador` | lista só os eventos do organizador logado, com link para a gestão e o estado (rascunho, publicado, cancelado). |
| `GET /organizador/eventos/novo` | formulário. |
| `POST /organizador/eventos` | campos `name`, `startsAt`, `venue`, `capacity`, `price`. Válido → 303 para a gestão; inválido → 422 com a mensagem, sem criar. |
| `GET /organizador/eventos/:id` | página de gestão (URL própria, R04). |
| `POST /organizador/eventos/:id/editar` | mesmos campos. Válido → 303 gestão; inválido → 422; evento cancelado → 409. |
| `POST /organizador/eventos/:id/publicar` | 303 gestão; cancelado → 409. Publicar já publicado não muda nada. |

Acesso (R13): visitante → 303 `/entrar`; participante → 403; organizador que não é dono, ou id inexistente → **404** com página genérica sem nenhum dado do evento.

Mensagens: `A data de início precisa estar no futuro`; `A lotação precisa ser um inteiro maior ou igual a 1`; `O preço precisa ser maior que zero`; `Preencha todos os campos`; `Evento cancelado não pode ser alterado`.

Gestão de evento cancelado: mostra o estado "cancelado", sem formulário de edição nem botão publicar.

## Pontos de extensão da gestão
A página de gestão compõe, em ordem, três seções, cada uma em um módulo próprio em `src/web/manage/`: `panel.ts`, `checkin.ts`, `cancel.ts`. Cada módulo exporta `section(ctx): Promise<Html>` e `routes(router)` (registrar POSTs sob `/organizador/eventos/:id`, já protegidos pela checagem de dono, com o evento em `res.locals.event`). Em F02 os três devolvem vazio e não registram rotas. F05 edita só `panel.ts` e `checkin.ts` (e arquivos novos); F06 edita só `cancel.ts` (e arquivos novos).
O contexto leva o evento, o `occupied` e uma mensagem de resultado opcional, e há uma função exportada para re-renderizar a página de gestão com resultado (para check-in e erros), com status HTTP escolhido.
