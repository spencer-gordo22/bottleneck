PRAGMA foreign_keys = ON;

-- the decision log: every action and proposal, append-only. shop state is replayed from changes_json.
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

CREATE TABLE price_series (
    series TEXT NOT NULL,
    date TEXT NOT NULL,
    value REAL NOT NULL,
    unit TEXT NOT NULL,
    PRIMARY KEY (series, date)
);
