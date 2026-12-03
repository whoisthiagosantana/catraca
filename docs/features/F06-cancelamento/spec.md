# F06 — Cancelamento: spec

Edita apenas `src/web/manage/cancel.ts` e arquivos novos (domínio e testes). Não mexe em `panel.ts`, `checkin.ts`, README nem em outras features.

- Gestão de evento publicado e não cancelado mostra o botão "Cancelar evento": `POST /organizador/eventos/:id/cancelar`. Rascunho e cancelado não mostram.
- `src/domain/cancel.ts`, em `withTx`:
  1. `lockEvent`;
  2. rascunho → recusa (409, `Só um evento publicado pode ser cancelado`); já cancelado → recusa (409, `Evento já cancelado`);
  3. `cancelled_at = now()`;
  4. **um único** `UPDATE tickets SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END WHERE event_id = $1 AND status IN ('pending','confirmed')`.
- Tudo na mesma transação: o efeito é imediato (bem dentro de 10 s). A trava do evento serializa com compra (F03), edição (F02) e entrega do gateway (F03); a entrega só atualiza `status = 'pending'`, então resposta tardia não muda nada.
- Sucesso → 303 para a gestão. Não existe rota para desfazer.
- Vitrine, API, edição, publicação e vagas já reagem a `cancelled_at` (F02–F04).
