# PRD — Catraca (MVP)

## 1. Produto

A Catraca vende ingressos para eventos pequenos (shows em bar, workshops, meetups). Atores:

| Ator | O que faz |
|---|---|
| Visitante | Sem login, vê a vitrine. |
| Participante | Cria conta (nome, e-mail, senha), entra, sai, compra ingresso e vê os próprios ingressos. |
| Organizador | Vem da seed (não há cadastro). Cria e opera os próprios eventos. |
| Parceiro | Sistema externo que vende pela API de parceiros, autenticado por chave. |

### Status do ingresso

| Rótulo na interface | Valor na API | Quando |
|---|---|---|
| pendente | `pending` | compra criada, aguardando o gateway |
| confirmado | `confirmed` | gateway aprovou |
| recusado | `declined` | gateway recusou |
| cancelado | `cancelled` | estava pendente quando o evento foi cancelado |
| estornado | `refunded` | estava confirmado quando o evento foi cancelado |

Check-in não é status: é um atributo separado (`checkedIn`).

## 2. Regras do brief (resumo rastreável)

| Regra | Resumo |
|---|---|
| R01 | Evento: nome, data/hora de início, local, lotação inteira ≥ 1, preço em reais > 0. Início no futuro, ao criar e ao editar. |
| R02 | Nasce rascunho. Só publicado e não cancelado aparece na vitrine e na listagem da API e aceita compras. |
| R03 | Lotação nunca menor que as vagas ocupadas. Preço novo vale só para compras posteriores. |
| R04 | Cada evento tem página de gestão com URL própria (editar, publicar, cancelar, check-in, painel). |
| R05 | Ocupadas = pendentes + confirmados. Disponíveis = lotação − ocupadas; evento cancelado: zero. |
| R06 | Compra de um ingresso (vitrine ou parceiro), nasce pendente, ocupa vaga e responde sem esperar o gateway. |
| R07 | Sem vaga a compra é recusada (vitrine: `Ingressos esgotados`; API: `sold_out`). Ocupadas nunca passam da lotação, nem sob concorrência. |
| R08 | Gateway aprova → confirmado. Recusa → recusado e a vaga é liberada. |
| R09 | Código único por ingresso. "Meus ingressos" mostra evento, status e código. |
| R10 | Check-in: a primeira situação verdadeira define a mensagem — (1) código inexistente ou de outro evento: `Ingresso inválido para este evento`; (2) evento cancelado: `Evento cancelado`; (3) ingresso não confirmado: `Ingresso não confirmado`; (4) já passou pelo check-in: `Ingresso já utilizado`; (5) senão: `Entrada liberada`. Em evento cancelado, `Evento cancelado` pode substituir o campo. |
| R11 | Cancelar evento publicado é irreversível: sai da vitrine e da API, não vende, não edita, não republica. Em até 10 s confirmados → estornados e pendentes → cancelados. Resposta tardia do gateway não muda status. |
| R12 | Painel (vitrine + API): Confirmados (inclui com check-in), Pendentes, Check-ins (confirmados com check-in), Vagas disponíveis (R05), Receita (soma do valor pago pelos confirmados, preço vigente na compra), Estornados. |
| R13 | Organizador só vê e opera os próprios eventos, inclusive por URL direta. Participante e visitante não acessam a área de organizador. |

### Gateway simulado (modo padrão)

| Final do cartão | Resultado | Prazo |
|---|---|---|
| 0001 | aprovado | 2 a 5 s |
| 0002 | recusado | 2 a 5 s |
| 0003 | aprovado | 30 a 40 s |
| 0004 | recusado | 30 a 40 s |
| outro | recusado | 2 a 5 s |

Cartão tem 16 dígitos; fora disso a compra é rejeitada antes de existir ingresso.

### API de parceiros (contrato fixo)

Cabeçalho `X-Api-Key` obrigatório; ausente ou inválido → `401 {"error":"unauthorized"}`. IDs são strings.

| Rota | Sucesso | Erros |
|---|---|---|
| `GET /api/partner/events` | `200` lista de `{id,name,startsAt,priceCents,availableSeats}` (publicados e não cancelados) | 401 |
| `POST /api/partner/events/{eventId}/purchases` com `{buyerEmail,cardNumber}` | `202 {ticketId,code,status:"pending"}` | nesta ordem após a chave: `422 invalid_request`, `404 event_not_available`, `409 sold_out` |
| `GET /api/partner/tickets/{ticketId}` (qualquer canal) | `200 {ticketId,code,eventId,status,checkedIn}` | `404 ticket_not_found` |

Compras pela API não se vinculam a conta de participante, mas contam para lotação, painel, check-in e cancelamento.

## 3. Features, Provides e Consumes

| ID | Feature | Wave |
|---|---|---|
| F01 | Fundação: harness, banco, contas, sessão e seed | 1 |
| F02 | Eventos do organizador: criar, editar, publicar, gestão, isolamento, vitrine | 2 |
| F03 | Vendas: compra na vitrine, lotação sob concorrência, gateway assíncrono, Meus ingressos | 3 |
| F04 | API de parceiros | 4 |
| F05 | Check-in e painel | 5 (paralela) |
| F06 | Cancelamento de evento | 5 (paralela) |

| ID | Provides | Consumes |
|---|---|---|
| F01 | comandos `up`/`down`/`gates`; PostgreSQL e migrações; transação; contas com papel; sessão e guardas de papel; layout HTML com escape; seed; chave de parceiro em configuração; servidores web e API | — |
| F02 | tabela e domínio de eventos (rascunho/publicado/cancelado); trava de linha do evento; listagem de eventos à venda; vitrine; página de gestão com pontos de extensão (painel, check-in, cancelamento); checagem de dono; bloqueio de edição de evento cancelado | F01 |
| F03 | tabela de ingressos; serviço único de compra; cálculo de vagas (R05) e piso de lotação (R03); gateway simulado assíncrono; consulta de ingresso; Meus ingressos | F01, F02 |
| F04 | rotas HTTP do parceiro; ingressos do canal parceiro (sem conta) | F01, F02, F03 |
| F05 | check-in na gestão; painel na gestão | F01, F02, F03, F04 |
| F06 | cancelamento irreversível com estorno/cancelamento dos ingressos | F01, F02, F03, F04 |

## 4. Grafo de dependências e waves

```mermaid
graph LR
  F01 --> F02
  F01 --> F03
  F02 --> F03
  F01 --> F04
  F02 --> F04
  F03 --> F04
  F01 --> F05
  F02 --> F05
  F03 --> F05
  F04 --> F05
  F01 --> F06
  F02 --> F06
  F03 --> F06
  F04 --> F06
```

(`A --> B`: B consome o que A provê.)

| Wave | Features | Forma |
|---|---|---|
| 1 | F01 | direto na `main` |
| 2 | F02 | direto na `main` |
| 3 | F03 | direto na `main` |
| 4 | F04 | direto na `main` |
| 5 | F05, F06 | **em paralelo**, uma branch e uma worktree por feature, integradas por PR |

F05 e F06 não dependem uma da outra: ambas leem o estado `cancelado` do evento, definido por F02, e os ingressos de F03.

## 5. Critérios de aceite por feature

### F01 — Fundação
- **F01-C1** Em clone limpo, `npm run up` deixa a web e a API acessíveis, com a seed carregada, sem outro passo; o PostgreSQL não publica porta no host.
- **F01-C2** `npm run down` encerra tudo o que a subida iniciou; subir de novo funciona e a seed roda outra vez sem erro.
- **F01-C3** `npm run gates` roda checagem de tipos e testes automatizados em containers e passa.
- **F01-C4** A seed cria dois organizadores e um participante, com as credenciais do README.
- **F01-C5** Visitante cria conta de participante, sai e entra de novo; e-mail repetido e senha errada são recusados.
- **F01-C6** O `AGENTS.md` da raiz traz os comandos, as regras e o mapa dos artefatos; `CLAUDE.md` aponta para ele.

### F02 — Eventos
- **F02-C1** Organizador cria evento com os campos de R01; nasce rascunho (R02).
- **F02-C2** Data de início no passado é rejeitada ao criar e ao editar; lotação < 1, preço ≤ 0 e campos vazios também (R01).
- **F02-C3** Rascunho fica fora da vitrine; publicado aparece, também para visitante (R02).
- **F02-C4** Cada evento tem página de gestão com URL própria, onde se edita e publica (R04).
- **F02-C5** Cada organizador só lista e opera os próprios eventos, inclusive por URL direta e por POST; participante e visitante não acessam a área (R13).
- **F02-C6** Evento marcado como cancelado não aparece na vitrine, não aceita edição nem publicação (R02, R11).

### F03 — Vendas e gateway
- **F03-C1** Participante compra um ingresso na vitrine; a compra nasce pendente, ocupa vaga e a resposta não espera o gateway (R06).
- **F03-C2** O gateway simulado segue a tabela de finais e prazos; aprovado confirma, recusado libera a vaga (R08, R05).
- **F03-C3** Cartão sem 16 dígitos é rejeitado sem criar ingresso.
- **F03-C4** "Meus ingressos" mostra evento, status e código único, só dos ingressos do próprio participante (R09).
- **F03-C5** Sem vaga a vitrine exibe `Ingressos esgotados`; sob rajadas simultâneas as ocupadas nunca passam da lotação (R07).
- **F03-C6** Reduzir a lotação abaixo das ocupadas é rejeitado, aumentar é aceito, e preço novo só vale para compras seguintes (R03, R05).

### F04 — API de parceiros
- **F04-C1** As três rotas exigem `X-Api-Key`; sem ou com chave errada, `401 unauthorized`.
- **F04-C2** A listagem traz só publicados e não cancelados, com os campos e tipos do contrato (R02, R05).
- **F04-C3** A compra responde `202` com `pending` sem esperar o gateway (R06) e os erros saem na ordem 422 → 404 → 409 (R07).
- **F04-C4** A consulta de ingresso devolve os cinco campos para qualquer canal; inexistente → `404 ticket_not_found`.
- **F04-C5** Duas rodadas, cada uma em evento novo de lotação 5, com 30 compras simultâneas: exatamente 5 `202` e 25 `409` (R07).

### F05 — Check-in e painel
- **F05-C1** O check-in exibe a mensagem exata de cada situação, na ordem de R10.
- **F05-C2** Entrada liberada marca o check-in uma única vez, mesmo com envios simultâneos (R10).
- **F05-C3** O painel mostra os seis números de R12.
- **F05-C4** A receita soma o preço vigente em cada compra (R12, R03).
- **F05-C5** Check-in e painel só são operáveis pelo organizador dono (R13, R04).

### F06 — Cancelamento
- **F06-C1** O organizador cancela um evento publicado pela página de gestão; rascunho não é cancelável; não há desfazer (R11, R04).
- **F06-C2** Em até 10 s confirmados viram estornados e pendentes viram cancelados; recusados continuam recusados (R11).
- **F06-C3** Resposta do gateway que chega depois não altera nenhum deles (R11, R08).
- **F06-C4** Evento cancelado sai da vitrine, não vende, não edita nem republica, e tem zero vagas disponíveis (R11, R05, R02).
- **F06-C5** Cancelamento simultâneo a compras não deixa ingresso pendente ou confirmado em evento cancelado (R11, R07).

## 6. Critérios cross-feature (um por aresta do grafo)

| ID | Aresta | Critério | Contrato que cobre |
|---|---|---|---|
| CF01 | F01→F02 | O organizador da seed, autenticado pela sessão de F01, cria eventos que ficam sob a sua conta; o participante da seed recebe 403 na área de organizador (R13). | F02 |
| CF02 | F01→F03 | Uma conta de participante criada pela interface compra e vê o ingresso em "Meus ingressos" após sair e entrar de novo (R09). | F03 |
| CF03 | F02→F03 | Evento publicado em F02 aceita compra; rascunho recusa compra mesmo por POST direto; a edição de F02 recusa lotação abaixo das vagas ocupadas por F03 (R02, R03). | F03 |
| CF04 | F01→F04 | A chave de parceiro configurada no ambiente que `npm run up` sobe, documentada no README, autentica a API sem outro passo. | F04 |
| CF05 | F02→F04 | Publicar um evento na gestão o faz aparecer na API com os mesmos nome, data e preço; rascunho não aparece (R02). | F04 |
| CF06 | F03→F04 | Compra pela API ocupa vaga vista pela vitrine (que passa a exibir `Ingressos esgotados`), e ingresso comprado na vitrine é consultável pela API (R06, R07, R08). | F04 |
| CF07 | F01→F05 | Visitante e participante não conseguem fazer check-in nem ver o painel, nem por POST direto (R13). | F05 |
| CF08 | F02→F05 | Check-in e painel aparecem na página de gestão do próprio evento; outro organizador recebe 404 sem dados (R04, R13). | F05 |
| CF09 | F03→F05 | O painel e o check-in refletem os status gravados por F03, inclusive após a resposta do gateway; ingresso de outro evento é inválido (R10, R12). | F05 |
| CF10 | F04→F05 | Ingresso vendido pela API entra no painel e no check-in como o da vitrine, e a consulta da API passa a mostrar `checkedIn: true` (R10, R12). | F05 |
| CF11 | F01→F06 | Visitante, participante e organizador não dono não conseguem cancelar, nem por POST direto (R13). | F06 |
| CF12 | F02→F06 | O cancelamento pela gestão usa o estado de F02: o evento some da vitrine e a gestão deixa de permitir editar e publicar (R11). | F06 |
| CF13 | F03→F06 | Ingressos criados por F03 são estornados/cancelados e o gateway pendente, ao responder, não os altera; "Meus ingressos" mostra o novo rótulo (R11, R08). | F06 |
| CF14 | F04→F06 | Após cancelar, o evento sai da listagem da API, a compra responde `404 event_not_available` e a consulta mostra `refunded`/`cancelled` (R11). | F06 |

## 7. Fora de escopo

- Deploy ou qualquer ambiente além do local.
- Gateway real, e-mail e notificações.
- App mobile e qualidade visual.
- Cadastro de organizador pelo produto.
- Mais de um ingresso por compra, mapa de assentos, cancelamento ou transferência de ingresso pelo participante.
- Atualização em tempo real (recarregar a página basta).
- Tratamento de múltiplos fusos: o produto usa o horário de Brasília (UTC−03:00).
