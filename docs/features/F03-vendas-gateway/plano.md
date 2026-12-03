# F03 — Plano

1. Migração `003_ingressos.sql`.
2. `occupancy.ts` real; mensagem de lotação na edição.
3. `gateway.ts`, `sales.ts`, `gateway-worker.ts`; worker em `main.ts`.
4. Vitrine com vagas e compra; `/meus-ingressos`.
5. Testes: faixas do gateway; atraso de teste ignorado fora de `APP_ENV=test`; confirmação e recusa; vaga liberada; rajada concorrente repetida em vários eventos; redução de lotação concorrendo com compra; resposta tardia sobre ingresso já alterado; preço por compra.
