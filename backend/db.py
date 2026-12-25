import os
import sqlite3
import tempfile
import threading
from pathlib import Path

import import_prices
import ontology

BACKEND = Path(__file__).resolve().parent
# own folder so the fly volume can mount here without hiding assumptions.json and the price csvs in data/
DB_PATH = BACKEND.parent / "data" / "db" / "bottleneck.db"
_tmp = tempfile.TemporaryDirectory(prefix="bottleneck-")  # removed when the app stops
SEED = Path(_tmp.name) / "seed.db"  # the original shop, built when the app starts (app.py)
_lock = threading.Lock()
_fresh = set()  # dbs whose price_series was reloaded from the saved csvs in this process


def _connect(path, write):
    db = sqlite3.connect(f"file:{path}" + ("" if write else "?mode=ro"), uri=True)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db


def _load_prices(db):
    db.execute("DELETE FROM price_series")
    import_prices.load_prices(db, import_prices.PRICES_DIR)


def get_db(write=False, path=None):
    """Open the db, building it on a fresh deploy. The first open in a process reloads prices from the csvs and
    copies assumptions.json into the objects again (values a decision set are kept), so new csvs and file edits
    reach a db that already has a decision log."""
    path = Path(path or DB_PATH)  # read at call time so tests can point it elsewhere
    if path not in _fresh:
        with _lock:
            if not path.exists():
                build(path).close()
            elif path not in _fresh:
                conn = _connect(path, write=True)
                try:
                    with conn:
                        _load_prices(conn)
                        ontology.seed(conn)
                finally:
                    conn.close()
            _fresh.add(path)
    return _connect(path, write)


def build(path=None):
    """Rebuild the db from schema.sql with prices from the saved csvs. Wipes the decision log (the one exception)."""
    path = Path(path or DB_PATH)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".building")
    tmp.unlink(missing_ok=True)
    db = _connect(tmp, write=True)
    db.executescript((BACKEND / "schema.sql").read_text())
    _load_prices(db)
    ontology.seed(db)
    db.commit()
    os.replace(tmp, path)  # readers never see a half-built db
    _fresh.add(path)
    return db
