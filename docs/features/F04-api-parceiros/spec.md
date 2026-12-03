# F04 — API de parceiros: spec

- App Express próprio (`src/api/`), porta 3001 do container, publicada em `127.0.0.1:${API_PORT:-3481}`.
- Primeiro middleware sob `/api/partner`: `X-Api-Key` comparada em tempo constante com `PARTNER_API_KEY`; falha → `401 {"error":"unauthorized"}` antes de ler o corpo.
- Corpo lido depois da chave; JSON malformado, ausência de campo, tipo não string, e-mail mal formado (`algo@dominio.tld`, sem espaços) ou `cardNumber` que não seja exatamente 16 dígitos → `422 {"error":"invalid_request"}`.
- Compra: chama `purchaseTicket` (F03) com `channel:'partner'`, sem `userId`. `event_not_available` → 404; `sold_out` → 409; ok → `202 {ticketId, code, status:"pending"}`. A ordem 422 → 404 → 409 decorre dessa sequência.
- Listagem: `listOnSaleWithSeats()` → `[{id,name,startsAt,priceCents,availableSeats}]`, `startsAt` no formato `YYYY-MM-DDTHH:MM:SS-03:00`.
- Consulta: `{ticketId, code, eventId, status, checkedIn}`; `checkedIn = checked_in_at != null`; inexistente → `404 {"error":"ticket_not_found"}`.
- Erro inesperado → `500 {"error":"internal_error"}`; rota desconhecida → `404 {"error":"not_found"}`.
- Pool do `pg` dimensionado para a rajada: requisições excedentes esperam conexão, não falham.
