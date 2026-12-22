# Catraca

Venda de ingressos para eventos pequenos: vitrine, compra com pagamento simulado e assíncrono, API de parceiros,
check-in, painel e cancelamento. O MVP foi construído por agentes a partir de um brief, com especificações ligadas
entre si e cada feature aprovada por um avaliador que não a implementou.

## Como rodar

**Pré-requisitos:** Linux ou macOS (no Windows, WSL), Docker com Compose, Git e Node.js LTS com npm. Não é preciso
`npm install` no host: o produto e os testes rodam em containers.

| Ação | Comando |
|---|---|
| Subir tudo (build, banco, migrações, seed) | `npm run up` |
| Derrubar tudo que a subida iniciou (os dados ficam no volume) | `npm run down` |
| Gates: checagem de tipos e testes automatizados, com banco descartável | `npm run gates` |
| Logs | `npm run logs` |

Para apagar também os dados locais: `docker compose down -v`. A seed roda a cada subida e não duplica nada.

## Endereços

| O quê | Endereço |
|---|---|
| Produto (`$WEB`) | <http://localhost:3480> |
| API de parceiros (`$API`) | <http://localhost:3481> |

As portas são publicadas só em `127.0.0.1`; o PostgreSQL não publica porta no host. `GET /healthz` responde 200 nos
dois serviços.

## Credenciais (somente locais)

| Papel | Nome | E-mail | Senha |
|---|---|---|---|
| Organizador A | Organizadora Alice | `alice@catraca.test` | `alice123` |
| Organizador B | Organizador Bruno | `bruno@catraca.test` | `bruno123` |
| Participante | Participante Carla | `carla@catraca.test` | `carla123` |

**Chave de parceiro** (`$KEY`, não é segredo real): `pk_catraca_local_7f3a9c2e`, no cabeçalho `X-Api-Key`.

Participantes também podem criar conta em `/cadastro`. Organizadores só existem pela seed.

### API de parceiros

| Rota | Sucesso | Erros |
|---|---|---|
| `GET /api/partner/events` | `200` com `[{id,name,startsAt,priceCents,availableSeats}]` | |
| `POST /api/partner/events/{eventId}/purchases` com `{buyerEmail,cardNumber}` | `202 {ticketId,code,status}` | `422 invalid_request`, `404 event_not_available`, `409 sold_out` |
| `GET /api/partner/tickets/{ticketId}` | `200 {ticketId,code,eventId,status,checkedIn}` | `404 ticket_not_found` |

Sem a chave, ou com chave errada, as três respondem `401 {"error":"unauthorized"}`.

```sh
curl -H 'X-Api-Key: pk_catraca_local_7f3a9c2e' http://localhost:3481/api/partner/events
curl -H 'X-Api-Key: pk_catraca_local_7f3a9c2e' -H 'Content-Type: application/json' \
  -d '{"buyerEmail":"ana@exemplo.com","cardNumber":"4000000000000001"}' \
  http://localhost:3481/api/partner/events/ID_DO_EVENTO/purchases
```

### Cartões do gateway simulado

16 dígitos; o final define a resposta, entregue depois da compra (que nasce pendente). O número não é gravado.

| Final | Resultado | Prazo |
|---|---|---|
| `0001` | aprovado | 2 a 5 s |
| `0002` | recusado | 2 a 5 s |
| `0003` | aprovado | 30 a 40 s |
| `0004` | recusado | 30 a 40 s |
| outro | recusado | 2 a 5 s |

## Mapa dos artefatos

| Artefato | Caminho |
|---|---|
| PRD (features, Provides/Consumes, grafo, waves, critérios) | [docs/PRD.md](docs/PRD.md) |
| Arquivo de estado | [docs/estado.json](docs/estado.json) |
| Porta de entrada dos agentes | [AGENTS.md](AGENTS.md) (o `CLAUDE.md` aponta para ele) |
| F01 Fundação | [docs/features/F01-fundacao/](docs/features/F01-fundacao/) |
| F02 Eventos do organizador | [docs/features/F02-eventos/](docs/features/F02-eventos/) |
| F03 Vendas e gateway | [docs/features/F03-vendas-gateway/](docs/features/F03-vendas-gateway/) |
| F04 API de parceiros | [docs/features/F04-api-parceiros/](docs/features/F04-api-parceiros/) |
| F05 Check-in e painel | [docs/features/F05-checkin-painel/](docs/features/F05-checkin-painel/) |
| F06 Cancelamento | [docs/features/F06-cancelamento/](docs/features/F06-cancelamento/) |

Cada pasta de feature tem `spec.md`, `plano.md`, `contrato.md` e `avaliacoes/` (um relatório por avaliação, nunca
alterado depois do commit). O estado aponta o relatório mais recente de cada uma.

### PRs da wave paralela (wave 5)

| Feature | Branch | PR |
|---|---|---|
| F05 Check-in e painel | `feat/f05-checkin-painel` | https://github.com/whoisthiagosantana/catraca/pull/1 |
| F06 Cancelamento | `feat/f06-cancelamento` | https://github.com/whoisthiagosantana/catraca/pull/2 |

## Decisões

### Stack e por quê
- **Node.js 26 (Active LTS) com TypeScript** executado direto pelo Node (type stripping), sem etapa de build;
  `tsc --noEmit` faz parte dos gates.
- **Express 5 e HTML renderizado no servidor**, sem framework de front-end: o brief não avalia design e a interface
  inteira pode ser exercitada por HTTP.
- **PostgreSQL 17** em container: a regra de lotação precisa de uma garantia que sobreviva a requisições
  simultâneas, e o banco oferece trava de linha e atualização condicional.
- **Docker Compose**, com comandos `npm` que só chamam o Docker: a máquina que roda precisa apenas de Docker, Git e
  Node.

### Como a R07 (lotação) é garantida sob concorrência
Toda compra roda numa transação que primeiro trava a linha do evento (`SELECT … FOR UPDATE`). Só **depois**, em
outro comando, conta os ingressos pendentes e confirmados e, se houver vaga, insere. Em `READ COMMITTED` cada comando
vê o que já foi comitado, e quem espera a trava conta o que o anterior gravou. Edição de lotação, cancelamento,
check-in e entrega do gateway usam a mesma trava, na mesma ordem (evento, depois ingressos). Não há contador nem
mutex em memória.

Referências: [Explicit Locking](https://www.postgresql.org/docs/17/explicit-locking.html) e
[Transaction Isolation](https://www.postgresql.org/docs/17/transaction-iso.html).

A prova está nos testes de rajada (várias rodadas, em eventos novos) e em testes determinísticos que seguram a trava.
Removendo o `FOR UPDATE`, eles falham: numa rodada, um evento aceitou 12 vendas em vez de 5.

### Como a resposta assíncrona do gateway foi implementada
A compra grava o ingresso pendente e uma cobrança em `gateway_charges` (resultado e horário da resposta, sorteado
dentro da faixa do cartão) e responde na hora. Um worker no próprio processo entrega as cobranças vencidas, e só
altera ingresso que **ainda está pendente** (`UPDATE … WHERE status = 'pending'`): resposta que chega depois do
cancelamento não muda nada. Como a cobrança fica no banco, reiniciar o app não perde respostas. O atraso pode ser
encurtado apenas com `APP_ENV=test` (usado nos gates); o produto sobe no modo padrão.

### Como a avaliação foi isolada do implementador
Cada feature tem um contrato escrito antes da implementação. Quem implementou foi um sub-agente; quem avaliou foi
**outro sub-agente, novo, de contexto vazio**, que recebeu só o contrato, o repositório e instruções de método
(clone limpo, tentar reprovar, evidência por item). O implementador era proibido de escrever em `avaliacoes/` e no
estado. O relatório foi commitado pela coordenação sem edição.

## Como foi construído

**Ferramentas:** Claude Code com Sonnet (`claude-sonnet-5-5`). Uma sessão não interativa, conduzida por um
coordenador Claude Opus, escreveu PRD, specs, planos e contratos, delegou implementação e avaliação a sub-agentes e
fez a integração.

**Prompts, em resumo:**
- implementador: "implemente a feature conforme spec, plano e contrato; não mude o acordo; commits pequenos por
  caminho; não escreva avaliação nem estado; entregue as saídas reais dos testes";
- na F03, a mais: "prove que o teste de rajada falha sem a trava";
- na wave 5, a mais: "outro agente faz a outra feature em paralelo; edite só os arquivos que a spec permite";
- avaliador: "você não implementou nada disto; tente reprovar; exercite cada item contra o produto num clone limpo;
  item não verificado é reprovado; gere um relatório novo".

**Iterações que aconteceram:**
- F01, avaliação 001: reprovada sem executar o produto, porque a sessão recusou a forma de comando exigida nas
  instruções (build sob `flock`).
- F01, avaliação 002: incompleta pelo mesmo tipo de motivo (comando com variáveis de ambiente na frente exigia
  aprovação). A coordenação mudou o método: um avaliador por vez, no projeto e nas portas padrão.
- Antes da avaliação 003, o implementador fez `npm run gates` se serializar entre worktrees e corrigiu um 500 com
  byte nulo em formulário. A 003 aprovou os 10 itens.
- A F01 aprovada ainda trazia um 500 com e-mail gigante (observação do avaliador); foi corrigido junto da F02.
- Na F04, a primeira execução dos gates do implementador falhou na checagem de tipos, corrigida antes da entrega.
- F02 a F06 foram aprovadas na primeira avaliação.
- F05 e F06 foram implementadas ao mesmo tempo, em duas worktrees, e avaliadas cada uma na própria branch.
- As duas branches, integradas numa branch local descartável, mergearam sem conflito de código, e o fluxo completo
  do produto (clone limpo, esperas reais do gateway, várias rajadas) passou. Numa cópia sem o `FOR UPDATE`, o mesmo
  fluxo reprovou: eventos de lotação 5 aceitaram até 12 vendas.

**Limitações conhecidas** (observações de avaliadores, fora dos contratos): sessões não expiram; o tempo do login
difere entre e-mail existente e inexistente; um rascunho cuja data venceu ainda pode ser publicado (a regra de data
vale ao criar e ao editar); bytes nulos em formulários são descartados; uma URL com codificação inválida na API
responde 400.

## Cópia isolada (outra worktree)

Para um segundo produto de pé, defina `COMPOSE_PROJECT_NAME`, `WEB_PORT` e `API_PORT` antes de `npm run up` (e use
os mesmos valores em `down` e `logs`). Os gates já se serializam sozinhos.
