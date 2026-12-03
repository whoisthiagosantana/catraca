# F01 — Fundação: spec

## Stack
- Node.js 26 (linha Active LTS), imagem `node:26-alpine`; TypeScript executado direto pelo Node (type stripping): só sintaxe apagável (sem `enum`, `namespace`, parameter properties), imports relativos com extensão `.ts`, `import type` para tipos. `tsc --noEmit` é gate.
- Express 5, `pg` 8, TypeScript 7 (dev). Versões exatas no `package.json`, com `package-lock.json`.
- PostgreSQL 17 (`postgres:17-alpine`), só na rede do compose, sem porta no host.
- HTML renderizado no servidor, sem framework de front-end e sem JavaScript no cliente.
- Testes: `node:test`, contra um PostgreSQL real em container.

## Compose e comandos
- `compose.yaml` com `name: catraca`, serviços `db` (volume nomeado, healthcheck) e `app` (healthcheck em `/healthz`).
- Portas publicadas só em `127.0.0.1`: web `${WEB_PORT:-3480}` → 3000; API `${API_PORT:-3481}` → 3001.
- `npm run up` = `docker compose up -d --build --wait`; `npm run down` = `docker compose down --remove-orphans` (o volume fica: subir de novo reaproveita os dados). `npm run logs` mostra os logs.
- `npm run gates` = script Node em `scripts/gates.mjs` que usa `compose.gates.yaml` em projeto próprio (`${GATES_PROJECT:-catraca-gates}`), banco descartável em tmpfs, roda `tsc --noEmit` e `node --test` dentro do container e sempre derruba o projeto (`down -v`) no fim, propagando o código de saída.
- No host só é preciso Docker e Node/npm; nenhum `npm install` no host.
- `COMPOSE_PROJECT_NAME`, `WEB_PORT`, `API_PORT` e `GATES_PROJECT` permitem rodar cópias isoladas (worktrees).

## Estrutura
```
src/main.ts            sobe: migrações, seed, web (3000), API (3001)
src/config.ts          variáveis de ambiente
src/db.ts              pool, query, withTx(fn)
src/migrate.ts         aplica migrations/*.sql em ordem, com pg_advisory_lock e tabela schema_migrations
src/seed.ts            idempotente (ON CONFLICT DO NOTHING)
src/ids.ts             IDs de texto com prefixo (usr_, evt_, tkt_)
src/auth/              senha (scrypt de node:crypto), sessões em tabela, guardas
src/web/app.ts         createWebApp()
src/web/html.ts        template `html` com escape automático
src/web/layout.ts      layout com navegação conforme o papel
src/api/app.ts         createApiApp()
migrations/001_contas.sql
test/helpers.ts        sobe web e API em portas efêmeras, limpa o banco, cliente HTTP com cookie
```

## Contas e sessão
- `users(id text, name, email unique (minúsculas), password_hash, role 'organizer'|'participant')`; `sessions(token, user_id, created_at)`.
- Cookie `catraca_session`, `HttpOnly`, `SameSite=Lax`, token aleatório de 32 bytes.
- Rotas: `GET/POST /cadastro` (`name`, `email`, `password` com mínimo de 6) cria **participante** e já autentica (303 `/`); `GET/POST /entrar` (`email`, `password`) → organizador vai a `/organizador`, participante a `/`; `POST /sair` encerra a sessão.
- Erros: cadastro inválido ou e-mail já usado → 422 (`E-mail já cadastrado`); login errado → 401 (`E-mail ou senha inválidos`).
- Guardas: `requireOrganizer` e `requireParticipant`: visitante → 303 `/entrar`; papel errado → 403.
- `GET /healthz` (web e API) → 200.
- `/` em F01 é uma página simples; F02 a transforma na vitrine.

## Seed
| Papel | Nome | E-mail | Senha |
|---|---|---|---|
| Organizador A | Organizadora Alice | `alice@catraca.test` | `alice123` |
| Organizador B | Organizador Bruno | `bruno@catraca.test` | `bruno123` |
| Participante | Participante Carla | `carla@catraca.test` | `carla123` |

Chave de parceiro (somente local, não é segredo real): `pk_catraca_local_7f3a9c2e`, passada ao `app` pela variável `PARTNER_API_KEY` no `compose.yaml`.

## Ambiente de teste
`APP_ENV=test` só no `compose.gates.yaml`.
