# F01 — Contrato de avaliação

## Pré-requisitos
Docker com Compose, Node.js LTS e npm no host. Clone limpo do repositório. Web em `http://localhost:3480`, API em `http://localhost:3481` (ou `WEB_PORT`/`API_PORT`, com `COMPOSE_PROJECT_NAME` próprio).

## Itens
| ID | Verificação | Esperado |
|---|---|---|
| I1 | Em clone limpo, `npm run up` (sem `npm install`). | Sai 0; `GET /healthz` 200 em web e API; `GET /` 200. |
| I2 | `docker compose ps` e `docker port` do serviço `db`. | `db` sem porta publicada no host; `app` publica só em 127.0.0.1. |
| I3 | `POST /entrar` com cada uma das três contas da spec/README. | 303 com cookie `catraca_session`; organizadores → `/organizador`, participante → `/`. |
| I4 | `npm run down`; conferir `docker ps` do projeto e as portas. | Nenhum container do projeto rodando; portas não respondem. |
| I5 | `npm run up` de novo; repetir I3; olhar os logs. | Sobe sem erro, seed roda de novo, 3 contas apenas (sem duplicar; conferir com `docker compose exec db psql -U catraca -d catraca -c 'select email,role from users'`). |
| I6 | `npm run gates`. | Sai 0; saída mostra `tsc` e testes `node:test` executados (> 0 testes); nenhum container do projeto de gates fica rodando. |
| I7 | `POST /cadastro` com dados novos; `GET /` com o cookie; `POST /sair`; `POST /entrar`. | Cadastro 303 e autenticado; depois de sair o cookie antigo não vale; entrar volta a funcionar. |
| I8 | Cadastro com e-mail repetido (variando maiúsculas) e login com senha errada. | 422 com `E-mail já cadastrado`; 401 com `E-mail ou senha inválidos`. |
| I9 | Ler `AGENTS.md` e `CLAUDE.md`. | `AGENTS.md` tem comandos up/down/gates, regras e mapa dos artefatos; `CLAUDE.md` aponta para ele. |
| I10 | Cadastrar nome `<script>alert(1)</script>` e ver a página autenticada. | O nome aparece escapado. |

## Mapeamento critério → itens
| Critério | Itens |
|---|---|
| F01-C1 | I1, I2 |
| F01-C2 | I4, I5 |
| F01-C3 | I6 |
| F01-C4 | I3, I5 |
| F01-C5 | I7, I8, I10 |
| F01-C6 | I9 |
