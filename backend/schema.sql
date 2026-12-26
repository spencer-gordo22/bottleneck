PRAGMA foreign_keys = ON;

-- the decision log: every action and proposal, append-only. replaying changes_json gives the shop state the objects hold.
CREATE TABLE decisions (
    id INTEGER PRIMARY KEY,
    action TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner', 'kitchen_manager', 'prep_cook')),
    at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    reason TEXT NOT NULL CHECK (trim(reason) <> ''),
    status TEXT NOT NULL CHECK (status IN ('applied', 'proposed', 'rejected')),
    proposal_id INTEGER REFERENCES decisions(id),
    inputs_json TEXT NOT NULL,
    changes_json TEXT NOT NULL,
    config_json TEXT NOT NULL,
    prices_json TEXT NOT NULL,
    expected_json TEXT NOT NULL
);

-- a proposal is approved or rejected at most once
CREATE UNIQUE INDEX one_decision_per_proposal ON decisions(proposal_id);

CREATE TRIGGER decisions_no_update BEFORE UPDATE ON decisions
BEGIN SELECT RAISE(ABORT, 'the decision log is append-only'); END;

CREATE TRIGGER decisions_no_delete BEFORE DELETE ON decisions
BEGIN SELECT RAISE(ABORT, 'the decision log is append-only'); END;

-- what was asked and answered in a save that came with an id: sent again after a lost connection, it gets the same answer and isn't saved twice
CREATE TABLE answers (
    request_id TEXT PRIMARY KEY,
    asked TEXT NOT NULL,
    answer TEXT NOT NULL
);

CREATE TABLE price_series (
    series TEXT NOT NULL,
    date TEXT NOT NULL,
    value REAL NOT NULL,
    unit TEXT NOT NULL,
    PRIMARY KEY (series, date)
);

-- the shop as objects with properties, seeded from assumptions.json and the price csvs (ontology.py).
-- values are json text: a number, a month string, a list or null
CREATE TABLE objects (
    type TEXT NOT NULL,
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    PRIMARY KEY (type, id)
);

CREATE TABLE object_properties (
    object_type TEXT NOT NULL,
    object_id TEXT NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    unit TEXT NOT NULL,
    source TEXT NOT NULL,
    kind TEXT NOT NULL,
    PRIMARY KEY (object_type, object_id, key),
    FOREIGN KEY (object_type, object_id) REFERENCES objects(type, id)
);

-- how objects relate: recipe requires ingredient (grams in properties), action can_change a type of object (to_type 'type', no row)
CREATE TABLE links (
    from_type TEXT NOT NULL,
    from_id TEXT NOT NULL,
    link_name TEXT NOT NULL,
    to_type TEXT NOT NULL,
    to_id TEXT NOT NULL,
    properties TEXT NOT NULL DEFAULT '{}',
    PRIMARY KEY (from_type, from_id, link_name, to_type, to_id)
);
