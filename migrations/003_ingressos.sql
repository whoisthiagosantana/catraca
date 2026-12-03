CREATE TABLE tickets (
  id            text PRIMARY KEY,
  event_id      text NOT NULL REFERENCES events (id),
  user_id       text REFERENCES users (id),
  buyer_email   text NOT NULL,
  code          text NOT NULL UNIQUE,
  channel       text NOT NULL CHECK (channel IN ('web', 'partner')),
  price_cents   int NOT NULL CHECK (price_cents > 0),
  status        text NOT NULL CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled', 'refunded')),
  checked_in_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX tickets_event_id_status_idx ON tickets (event_id, status);
CREATE INDEX tickets_user_id_idx ON tickets (user_id);

-- O lado do gateway simulado: a resposta já decidida e quando entregá-la. O cartão não é gravado.
CREATE TABLE gateway_charges (
  ticket_id    text PRIMARY KEY REFERENCES tickets (id),
  approve      boolean NOT NULL,
  respond_at   timestamptz NOT NULL,
  delivered_at timestamptz
);

CREATE INDEX gateway_charges_due_idx ON gateway_charges (respond_at) WHERE delivered_at IS NULL;
