# F02 — Contrato de avaliação

## Pré-requisitos
Produto de pé com `npm run up` (projeto e portas conforme o README ou variáveis de ambiente). Contas da seed. Rotas e campos na `spec.md`. Banco: `docker compose exec db psql -U catraca -d catraca`.

## Itens
| ID | Verificação | Esperado |
|---|---|---|
| I1 | Como `alice`, `POST /organizador/eventos` com data futura, lotação 2, preço `100,00`. | 303 para `/organizador/eventos/evt_…`; gestão mostra os dados e "rascunho". |
| I2 | Criar com data de ontem. | 422 com `A data de início precisa estar no futuro`; nada criado. |
| I3 | Criar com lotação `0`, lotação `1.5`, preço `0`, preço `-1`, nome vazio. | Todos 422, nada criado. |
| I4 | Editar o evento de I1 para data passada. | 422, dados preservados. |
| I5 | Deslogado, `GET /` antes e depois de `POST …/publicar`. | Rascunho não aparece; publicado aparece com nome e `R$ 100,00`. |
| I6 | Editar nome, local, preço e lotação pela gestão. | 303 e novos valores na gestão e vitrine. |
| I7 | Como `bruno`: `GET /organizador`; `GET`, `POST editar` e `POST publicar` no evento de `alice`. | Lista não mostra; 404 sem nome, local nem números do evento; nada muda. |
| I8 | Participante (`carla`) e visitante em `/organizador`, na gestão e no `POST /organizador/eventos`. | Participante 403; visitante 303 `/entrar`; sem dados do evento; nada criado. |
| I9 | Marcar um evento publicado como cancelado por SQL (`update events set cancelled_at=now() where id=…`); ver vitrine, gestão, `POST editar` e `POST publicar`. | Fora da vitrine; gestão sem formulário de edição nem publicar; POSTs 409; dados preservados. |
| I10 | `npm run gates`. | Sai 0, com testes de eventos. |

## Mapeamento critério → itens
| Critério | Itens |
|---|---|
| F02-C1 | I1 |
| F02-C2 | I2, I3, I4 |
| F02-C3 | I5 |
| F02-C4 | I1, I6 |
| F02-C5 | I7, I8 |
| F02-C6 | I9 |
| CF01 | I1, I7, I8 |
