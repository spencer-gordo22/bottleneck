PRAGMA foreign_keys = ON;

CREATE TABLE orders (
    id INTEGER PRIMARY KEY,
    part_type TEXT NOT NULL,
    qty_accepted_needed INTEGER NOT NULL CHECK (qty_accepted_needed > 0),
    due_days INTEGER NOT NULL CHECK (due_days >= 0),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'make_committed', 'buy_committed')),
    is_sample INTEGER NOT NULL DEFAULT 0 CHECK (is_sample IN (0, 1))
);

CREATE TABLE stations (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL CHECK (name IN ('layup', 'cure', 'trim', 'inspect')),
    capacity INTEGER,
    mode TEXT
);

CREATE TABLE production_runs (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id),
    qty_started INTEGER NOT NULL,
    config_json TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE supplier_quotes (
    id INTEGER PRIMARY KEY,
    offer_id TEXT NOT NULL UNIQUE,
    supplier TEXT,
    city TEXT,
    part_type TEXT,
    material TEXT,
    price_tiers_json TEXT NOT NULL DEFAULT '[]',
    moq INTEGER,
    lead_days INTEGER,
    landed_cost_low REAL,
    landed_cost_high REAL,
    verified INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0, 1)),
    notes TEXT,
    frozen INTEGER NOT NULL DEFAULT 0 CHECK (frozen IN (0, 1))
);

CREATE TABLE decisions (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id),
    choice TEXT NOT NULL CHECK (choice IN ('make', 'buy')),
    quote_id INTEGER REFERENCES supplier_quotes(id),
    run_id INTEGER REFERENCES production_runs(id),
    inputs_json TEXT,
    assumptions_json TEXT,
    predicted_json TEXT,
    actor TEXT NOT NULL,
    role TEXT,
    reason TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE five_whys (
    id INTEGER PRIMARY KEY,
    decision_id INTEGER NOT NULL REFERENCES decisions(id),
    problem TEXT NOT NULL,
    why1 TEXT,
    why2 TEXT,
    why3 TEXT,
    why4 TEXT,
    why5 TEXT,
    root_cause TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE action_log (
    id INTEGER PRIMARY KEY,
    at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actor TEXT NOT NULL,
    role TEXT,
    action TEXT NOT NULL,
    object_type TEXT NOT NULL,
    object_id INTEGER,
    before_json TEXT,
    after_json TEXT,
    reason TEXT
);
