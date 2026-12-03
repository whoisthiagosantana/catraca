# Catraca

Venda de ingressos para eventos pequenos. O produto e suas regras estão em [docs/PRD.md](docs/PRD.md);
quem desenvolve (pessoa ou agente) começa pelo [AGENTS.md](AGENTS.md).

## Pré-requisitos

Docker com Compose, Git e Node.js LTS com npm. Não é preciso `npm install` no host: tudo roda em containers.

## Comandos

| Ação | Comando |
|---|---|
| Subir tudo (build, banco, migrações, seed) | `npm run up` |
| Derrubar tudo que a subida iniciou (os dados ficam no volume) | `npm run down` |
| Gates: checagem de tipos e testes, em containers, com banco descartável | `npm run gates` |
| Logs | `npm run logs` |

Para apagar também os dados locais: `docker compose down -v`.

## Endereços

| Serviço | Endereço |
|---|---|
| Web | <http://localhost:3480> |
| API de parceiros | <http://localhost:3481> |

As portas são publicadas só em `127.0.0.1`; o PostgreSQL não publica porta no host.
`GET /healthz` responde 200 nos dois serviços.

## Contas da seed (somente local)

| Papel | Nome | E-mail | Senha |
|---|---|---|---|
| Organizador A | Organizadora Alice | `alice@catraca.test` | `alice123` |
| Organizador B | Organizador Bruno | `bruno@catraca.test` | `bruno123` |
| Participante | Participante Carla | `carla@catraca.test` | `carla123` |

Participantes também podem criar conta em `/cadastro`. Organizadores só existem pela seed.

## Chave de parceiro (somente local, não é segredo real)

`pk_catraca_local_7f3a9c2e`, enviada no cabeçalho `X-Api-Key`.

## Cartões do gateway simulado

O número tem 16 dígitos e o final define a resposta, entregue depois da compra (que nasce pendente).
O número não é gravado.

| Final | Resultado | Prazo |
|---|---|---|
| `0001` | aprovado | 2 a 5 s |
| `0002` | recusado | 2 a 5 s |
| `0003` | aprovado | 30 a 40 s |
| `0004` | recusado | 30 a 40 s |
| outro | recusado | 2 a 5 s |

Exemplo: `4000000000000001`.

## Cópia isolada (outra worktree)

Defina `COMPOSE_PROJECT_NAME`, `WEB_PORT`, `API_PORT` e `GATES_PROJECT` para rodar sem colidir:

```sh
COMPOSE_PROJECT_NAME=catraca-b WEB_PORT=3580 API_PORT=3581 npm run up
GATES_PROJECT=catraca-b-gates npm run gates
```

Use as mesmas variáveis em `npm run down` e `npm run logs`.
