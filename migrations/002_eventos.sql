CREATE TABLE events (
  id           text PRIMARY KEY,
  organizer_id text NOT NULL REFERENCES users (id),
  name         text NOT NULL,
  venue        text NOT NULL,
  starts_at    timestamptz NOT NULL,
  capacity     int NOT NULL CHECK (capacity >= 1),
  price_cents  int NOT NULL CHECK (price_cents > 0),
  published_at timestamptz,
  cancelled_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX events_organizer_id_idx ON events (organizer_id);
