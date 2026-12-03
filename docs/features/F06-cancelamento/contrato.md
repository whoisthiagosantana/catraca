# F06 — Contrato de avaliação

## Pré-requisitos
Produto de pé com `npm run up`, modo padrão, na branch ou commit avaliado. Contas da seed, `$API`/`$KEY` do README. O painel e o check-in pertencem a F05 e não são exigidos aqui.

## Itens
| ID | Verificação | Esperado |
|---|---|---|
| I1 | Gestão de evento publicado: botão e `POST …/cancelar`. | 303; gestão mostra "cancelado", sem editar, publicar nem cancelar. |
| I2 | `POST cancelar` em rascunho; repetir em cancelado; `POST editar` e `POST publicar` em cancelado. | 409 em todos; nada muda. |
| I3 | Evento com lotação 5: compra lenta `…0003` (T5), compra `…0001` (T6) já confirmada, um recusado (`…0002`) e uma lenta `…0004`; cancelar antes de 30 s da T5. | Em até 10 s (consultar a API): T6 `refunded`, T5 e a `…0004` `cancelled`, o recusado continua `declined`. |
| I4 | 45 s após a T5, consultar tudo de novo. | Nenhum status mudou. |
| I5 | Vitrine, `GET $API/api/partner/events` e compra pela API; `POST` de compra pela vitrine. | Evento ausente; `404 {"error":"event_not_available"}`; vitrine 404; sem ingresso novo. |
| I6 | Vagas disponíveis do evento cancelado (código/SQL: nenhuma ocupação restante; listagem ausente). | Nenhum ingresso `pending`/`confirmed`; disponíveis = 0 por R05. |
| I7 | Em 3 eventos novos: disparar 30 compras simultâneas pela API e cancelar no meio. | Após 45 s, zero ingressos `pending` ou `confirmed` nesses eventos; compras posteriores 404. |
| I8 | `bruno`, `carla` e visitante em `POST cancelar` no evento de `alice`. | 404 / 403 / 303 `/entrar`; evento continua publicado. |
| I9 | Ingresso comprado na vitrine em evento cancelado: `/meus-ingressos`. | `estornado` (era confirmado) ou `cancelado` (era pendente). |
| I10 | `npm run gates`. | Passa. |

## Mapeamento critério → itens
| Critério | Itens |
|---|---|
| F06-C1 | I1, I2 |
| F06-C2 | I3 |
| F06-C3 | I4 |
| F06-C4 | I1, I2, I5, I6 |
| F06-C5 | I7 |
| CF11 | I8 |
| CF12 | I1, I2, I5 |
| CF13 | I3, I4, I9 |
| CF14 | I3, I5 |
