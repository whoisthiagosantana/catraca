# AGENTS.md — Catraca

Porta de entrada dos agentes neste repositório.

## Comandos
| Ação | Comando |
|---|---|
| Subir tudo (build, banco, migrações, seed) | `npm run up` |
| Derrubar tudo que a subida iniciou | `npm run down` |
| Gates (tipos + testes, em containers) | `npm run gates` |
| Logs | `npm run logs` |

Web: `http://localhost:3480` · API de parceiros: `http://localhost:3481`. Credenciais e chave no `README.md`.
Os gates se serializam sozinhos entre worktrees: roda uma execução por vez na máquina e as demais esperam a vez.
Cópia isolada (worktree): defina `COMPOSE_PROJECT_NAME`, `WEB_PORT`, `API_PORT` e `GATES_PROJECT`.
No host só há Docker, Git e Node.js: não instale outro runtime; o PostgreSQL não publica porta.

## Regras do projeto
1. As regras do produto são R01–R13 em `docs/PRD.md`. Não invente requisito.
2. TypeScript executado direto pelo Node: só sintaxe apagável, imports relativos com `.ts`, `import type` para tipos.
3. Toda escrita que dependa do estado ou da lotação de um evento roda em transação e começa por `lockEvent` (ordem: evento, depois ingressos). Nada de trava em memória.
4. Status de ingresso só muda por `UPDATE` condicional ao status de origem.
5. HTML sempre pelo template `html` (escape automático). Área de organizador sempre com checagem de dono (404 para o que não é seu).
6. O modo padrão usa o gateway simulado com os prazos reais. `GATEWAY_TEST_DELAY_MS` só vale com `APP_ENV=test`.
7. Quem implementa não avalia. Relatório de avaliação commitado nunca é alterado: correção gera relatório novo.
8. Commits pequenos, por caminho explícito (nunca `git add -A`).
9. Ao concluir uma feature, atualize `docs/estado.json`.

## Mapa dos artefatos
| Artefato | Caminho |
|---|---|
| PRD (features, dependências, waves, critérios) | `docs/PRD.md` |
| Estado do projeto | `docs/estado.json` |
| F01 Fundação | `docs/features/F01-fundacao/` |
| F02 Eventos | `docs/features/F02-eventos/` |
| F03 Vendas e gateway | `docs/features/F03-vendas-gateway/` |
| F04 API de parceiros | `docs/features/F04-api-parceiros/` |
| F05 Check-in e painel | `docs/features/F05-checkin-painel/` |
| F06 Cancelamento | `docs/features/F06-cancelamento/` |

Cada pasta tem `spec.md`, `plano.md`, `contrato.md` e `avaliacoes/` (um relatório novo por avaliação).

## Fluxo de uma feature
spec → plano → contrato → implementação → avaliação por agente de contexto vazio (só contrato e repositório) → correção e nova avaliação até aprovar tudo → estado atualizado.
