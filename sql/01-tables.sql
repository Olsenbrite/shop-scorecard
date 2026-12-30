-- What was agreed: weeks, shops, and the weight and target of each measure.
CREATE TABLE weeks (week_start TEXT PRIMARY KEY);

CREATE TABLE shops (
  shop             TEXT PRIMARY KEY,
  daily_target_ngn REAL NOT NULL
);

CREATE TABLE measures (
  measure     TEXT PRIMARY KEY,
  weight      REAL NOT NULL,
  target      REAL NOT NULL,   -- this result or better earns 100 points
  zero_at     REAL NOT NULL,   -- this result or worse earns 0 points
  min_records INTEGER NOT NULL -- fewer records than this and the shop is not ranked
);

-- Every line that arrived, including the ones we could not use.
CREATE TABLE import_rows (
  row_id INTEGER PRIMARY KEY,
  export TEXT NOT NULL,
  file   TEXT NOT NULL,
  line   INTEGER NOT NULL,
  raw    TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('used', 'corrected', 'excluded')),
  reason TEXT NOT NULL
);

-- Clean rows only. UNIQUE is a second guard: a repeat that slips past cleaning stops the build.
CREATE TABLE sales (
  row_id    INTEGER PRIMARY KEY REFERENCES import_rows,
  shop      TEXT NOT NULL REFERENCES shops,
  day       TEXT NOT NULL,
  sales_ngn REAL NOT NULL,
  UNIQUE (shop, day)
);

CREATE TABLE stock (
  row_id        INTEGER PRIMARY KEY REFERENCES import_rows,
  shop          TEXT NOT NULL REFERENCES shops,
  day           TEXT NOT NULL,
  items_checked INTEGER NOT NULL,
  items_out     INTEGER NOT NULL,
  UNIQUE (shop, day)
);

CREATE TABLE deliveries (
  row_id      INTEGER PRIMARY KEY REFERENCES import_rows,
  delivery_id TEXT NOT NULL UNIQUE,
  shop        TEXT NOT NULL REFERENCES shops,
  due         TEXT NOT NULL,
  arrived     TEXT -- NULL means it has not arrived
);
