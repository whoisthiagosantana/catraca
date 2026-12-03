# F01 — Plano

1. `package.json`, `package-lock.json`, `tsconfig.json`, `.gitignore`, `.dockerignore`, `Dockerfile`.
2. `compose.yaml`, `compose.gates.yaml`, `scripts/gates.mjs`.
3. `config`, `db`, `migrate`, `migrations/001_contas.sql`, `ids`, `seed`.
4. `auth/`, `web/` (html, layout, cadastro/entrar/sair, guardas), `api/app.ts` (só healthz e 404 JSON), `main.ts`.
5. `test/helpers.ts` e testes de contas, guardas, seed idempotente e escape de HTML.
6. Verificar `npm run up`, `down`, `up`, `gates`.
