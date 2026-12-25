import os
import sqlite3
import tempfile
from contextvars import ContextVar
from pathlib import Path

import import_prices
import ontology

BACKEND = Path(__file__).resolve().parent
_tmp = tempfile.TemporaryDirectory(prefix="bottleneck-")  # removed when the app stops
SEED = Path(_tmp.name) / "seed.db"  # the original shop, built when the app starts (app.py)
current = ContextVar("current", default=None)  # the caller's own copy of the shop while a request runs (app.py)


def _connect(path, write):
    db = sqlite3.connect(f"file:{path}" + ("?mode=rw" if write else "?mode=ro"), uri=True)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db


def get_db(write=False, path=None):
    return _connect(path or current.get() or SEED, write)  # read at call time so tests can point SEED elsewhere


def build():
    """Build the seed: schema.sql, the saved price csvs and assumptions.json, with an empty decision log."""
    tmp = SEED.with_name("building.db")
    tmp.write_bytes(b"")  # empty, and there: _connect never makes a new file
    db = _connect(tmp, write=True)
    db.executescript((BACKEND / "schema.sql").read_text())
    import_prices.load_prices(db, import_prices.PRICES_DIR)
    ontology.seed(db)
    db.commit()
    db.close()
    os.replace(tmp, SEED)  # nobody sees a half-built one
