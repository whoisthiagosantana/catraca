# F05 — Check-in e painel: spec

Edita apenas `src/web/manage/panel.ts`, `src/web/manage/checkin.ts` e arquivos novos (domínio e testes). Não mexe em `cancel.ts`, README nem em outras features.

## Check-in (`src/domain/checkin.ts`)
- `POST /organizador/eventos/:id/checkin`, campo `code` (aparado, sem diferenciar maiúsculas). Responde 200 com a página de gestão e o resultado em `<p data-testid="checkin-result">mensagem</p>`.
- Em `withTx`, com `lockEvent`; depois, na ordem de R10:
  1. não há ingresso com esse código **neste evento** → `Ingresso inválido para este evento`;
  2. evento cancelado → `Evento cancelado`;
  3. status ≠ confirmado → `Ingresso não confirmado`;
  4. `checked_in_at` preenchido → `Ingresso já utilizado`;
  5. `UPDATE … SET checked_in_at = now() WHERE id = $1 AND checked_in_at IS NULL AND status = 'confirmed'` → `Entrada liberada` (0 linhas → `Ingresso já utilizado`).
- O campo continua disponível em evento cancelado, e vale a lista.
- Rascunho: o campo existe e a lista se aplica (não há ingressos).

## Painel (`src/domain/panel.ts`)
Uma única consulta agregada sobre `tickets` do evento, todos os canais:
`confirmed` = status confirmado; `pending`; `checkins` = confirmado com `checked_in_at`; `available` = `availableSeats` de F03 (0 se cancelado); `revenue` = soma de `price_cents` dos confirmados; `refunded`.
HTML: para cada número `<dd data-metric="confirmed|pending|checkins|available|revenue|refunded">`, com rótulos `Confirmados`, `Pendentes`, `Check-ins`, `Vagas disponíveis`, `Receita`, `Estornados`; receita no formato `R$ 350,00`.
