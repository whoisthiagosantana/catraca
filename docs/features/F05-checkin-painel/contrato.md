# F05 — Contrato de avaliação

## Pré-requisitos
Produto de pé com `npm run up`, modo padrão, na branch ou commit avaliado. Contas da seed, `$API`/`$KEY` do README. Eventos pela interface; ingressos pela vitrine e pela API. O cancelamento pela interface pertence a F06: aqui o evento é marcado cancelado por SQL (`update events set cancelled_at=now() where id=…`).

## Itens
| ID | Verificação | Esperado |
|---|---|---|
| I1 | Check-in de código confirmado (vitrine). | `Entrada liberada` em `data-testid="checkin-result"`. |
| I2 | Mesmo código de novo (e em minúsculas, com espaços). | `Ingresso já utilizado`. |
| I3 | Códigos de ingresso pendente e recusado. | `Ingresso não confirmado`. |
| I4 | `ZZZZZZZZ`, vazio e código de ingresso de outro evento (do mesmo e de outro organizador). | `Ingresso inválido para este evento`. |
| I5 | Evento cancelado por SQL: código confirmado dele, e código de outro evento. | `Evento cancelado`; `Ingresso inválido para este evento`. |
| I6 | 20 envios simultâneos do mesmo código confirmado. | Exatamente um `Entrada liberada`. |
| I7 | Cenário: lotação 3; 2 confirmados (um da vitrine, um da API) a R$ 100,00; mudar preço para R$ 150,00; 1 confirmado pela API; 1 recusado. | Painel: Confirmados 3, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita `R$ 350,00`, Estornados 0. |
| I8 | Check-in de um deles e recarregar. | Check-ins 1; Confirmados continua 3. |
| I9 | Compra lenta (`…0003`) pendente; recarregar o painel antes e depois da resposta. | Antes: Pendentes 1, vaga ocupada, receita sem ele; depois (45 s): confirmado e somado. |
| I10 | Painel de evento cancelado por SQL com ingresso em `refunded` (ajustado por SQL) que tinha check-in. | Vagas disponíveis 0; Estornados 1; Check-ins e Receita não o contam. |
| I11 | Como `bruno`, `GET` gestão e `POST checkin` no evento de `alice`; como `carla` e visitante. | 404 / 403 / 303 `/entrar`, sem dados do evento; nenhum check-in gravado. |
| I12 | Ingresso da API: check-in e depois `GET $API/api/partner/tickets/{id}`. | `Entrada liberada`; `checkedIn: true`, `status: "confirmed"`. |
| I13 | `npm run gates`. | Passa. |

## Mapeamento critério → itens
| Critério | Itens |
|---|---|
| F05-C1 | I1, I2, I3, I4, I5 |
| F05-C2 | I2, I6 |
| F05-C3 | I7, I8, I9, I10 |
| F05-C4 | I7 |
| F05-C5 | I11 |
| CF07 | I11 |
| CF08 | I1, I11 |
| CF09 | I3, I4, I9 |
| CF10 | I7, I12 |
