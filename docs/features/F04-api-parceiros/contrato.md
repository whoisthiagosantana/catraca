# F04 — Contrato de avaliação

## Pré-requisitos
Produto de pé com `npm run up`, modo padrão. `$API` e `$KEY` conforme o README. Eventos criados pela interface do organizador.

## Itens
| ID | Verificação | Esperado |
|---|---|---|
| I1 | As três rotas sem cabeçalho e com chave errada (inclusive POST com corpo inválido). | `401 {"error":"unauthorized"}` em todas. |
| I2 | `$KEY` do README contra o produto recém-subido. | 200 sem nenhum outro passo. |
| I3 | Criar evento (rascunho), listar; publicar, listar. | Rascunho ausente; publicado com `id`,`name`,`startsAt` (ISO com `-03:00`),`priceCents`,`availableSeats` e nada além disso; valores iguais aos da gestão. |
| I4 | Evento marcado cancelado por SQL. | Fora da listagem; compra `404 event_not_available`. |
| I5 | Compra válida. | `202` com exatamente `ticketId`,`code`,`status:"pending"`, resposta < 1,5 s. |
| I6 | Corpos: sem `buyerEmail`, sem `cardNumber`, e-mail `ana@`, cartão `123`, cartão numérico (sem aspas), JSON quebrado, sem corpo. | `422 {"error":"invalid_request"}` em todos. |
| I7 | Ordem: corpo inválido em evento inexistente; corpo válido em evento inexistente, em rascunho; compra em evento lotado; corpo inválido em evento lotado. | 422; 404; 404; 409 `sold_out`; 422. |
| I8 | Consulta de ingresso da API e de ingresso comprado na vitrine; id inexistente. | `200` com `ticketId,code,eventId,status,checkedIn:false`; `404 ticket_not_found`. |
| I9 | Lotar evento pela API e abrir a vitrine como participante. | `availableSeats` 0 e `Ingressos esgotados`. |
| I10 | Compra `…0004` e depois `…0001` num evento: consultar status ao longo de 45 s; `availableSeats`. | `pending` → `declined` liberando vaga; `0001` `confirmed` em até 5 s. |
| I11 | Duas rodadas (ou mais), cada uma em evento novo de lotação 5: `seq 30 \| xargs -P 30` com compras. | Exatamente 5 `202` e 25 `409` em cada; banco com 5 ocupadas. |
| I12 | `npm run gates`. | Passa. |

## Mapeamento critério → itens
| Critério | Itens |
|---|---|
| F04-C1 | I1, I2 |
| F04-C2 | I3, I4 |
| F04-C3 | I5, I6, I7 |
| F04-C4 | I8 |
| F04-C5 | I11 |
| CF04 | I2 |
| CF05 | I3 |
| CF06 | I8, I9, I10 |
