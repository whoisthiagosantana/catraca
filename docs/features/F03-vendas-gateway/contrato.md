# F03 — Contrato de avaliação

## Pré-requisitos
Produto de pé com `npm run up`, no modo padrão (sem `APP_ENV=test`). Contas da seed. Eventos criados pela interface do organizador. Rotas na `spec.md`. Banco: `docker compose exec db psql -U catraca -d catraca`. Ainda não há API de parceiros: a concorrência é exercitada com vários participantes (ou o mesmo cookie) em `POST /eventos/:id/comprar`.

## Itens
| ID | Verificação | Esperado |
|---|---|---|
| I1 | Participante recém-cadastrado compra com `4000000000000001`; medir o tempo da resposta; abrir `/meus-ingressos` de imediato. | 303 em < 1,5 s; ingresso `pendente` com nome do evento e código. |
| I2 | Recarregar `/meus-ingressos` até 5 s após a compra. | `confirmado`. |
| I3 | Compra com `4000000000000002` e outra com final `0009`, em evento de lotação 2. | Enquanto pendentes, ocupam vaga; em até 5 s viram `recusado` e a vaga volta. |
| I4 | Compra com `4000000000000003` e `4000000000000004`; observar aos ~25 s e ~45 s; medir `respond_at - created_at` no banco. | Pendentes aos 25 s; aos 45 s `confirmado` e `recusado`; atrasos entre 30 e 40 s. |
| I5 | Cartão `123`, 17 dígitos, com letras. | 422 `Número do cartão inválido`; contagem de `tickets` não muda. |
| I6 | Dois participantes: cada um vê só os seus; códigos distintos. | Isolamento e unicidade. |
| I7 | Evento de lotação 1 já ocupada: ver vitrine e `POST` direto. | Vitrine exibe `Ingressos esgotados`; POST 409 com a mesma mensagem. |
| I8 | Três rodadas, cada uma em evento novo de lotação 5, com 30 `POST` simultâneos (`xargs -P 30`). | Exatamente 5 com 303 e 25 com 409 em todas; no banco, ocupadas = 5. |
| I9 | Editar lotação para menos que as ocupadas (com uma pendente e uma confirmada), depois para mais. | 422 `A lotação não pode ficar menor que as vagas ocupadas`; aumento aceito. |
| I10 | Comprar, mudar o preço, comprar de novo; consultar `price_cents`. | Cada ingresso guarda o preço vigente na sua compra. |
| I11 | Compra por POST direto em evento rascunho, e em evento publicado marcado cancelado por SQL. | 404 em ambos; sem ingresso novo. |
| I12 | Cadastrar participante, comprar, sair, entrar. | Ingresso continua em `/meus-ingressos`. |
| I13 | Comprar com cartão lento, reiniciar o app (`docker compose restart app`). | A cobrança é respondida mesmo assim. |
| I14 | Comprar com `4000000000000003`, alterar o status por SQL para `cancelled` antes dos 30 s, esperar 45 s. | Continua `cancelled`. |
| I15 | `npm run gates`; conferir no `compose.yaml` que não há `APP_ENV=test` nem `GATEWAY_TEST_DELAY_MS`. | Passa; modo padrão sem atraso de teste. |

## Mapeamento critério → itens
| Critério | Itens |
|---|---|
| F03-C1 | I1 |
| F03-C2 | I2, I3, I4, I13, I14, I15 |
| F03-C3 | I5 |
| F03-C4 | I1, I6 |
| F03-C5 | I7, I8 |
| F03-C6 | I9, I10 |
| CF02 | I12 |
| CF03 | I1, I9, I11 |
