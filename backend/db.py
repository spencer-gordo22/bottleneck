import os
import sqlite3
import threading
from pathlib import Path

from import_prices import load_prices
from import_quotes import import_csv

BACKEND = Path(__file__).resolve().parent
# own folder so the fly volume can mount here without hiding the csv and assumptions.json in data/
DB_PATH = BACKEND.parent / "data" / "db" / "bottleneck.db"
_build_lock = threading.Lock()


def _connect(path, write):
    db = sqlite3.connect(f"file:{path}" + ("" if write else "?mode=ro"), uri=True)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db


def get_db(write=False, path=None):
    """Open the db, building it first if it does not exist yet (fresh deploy)."""
    path = Path(path or DB_PATH)  # read at call time so tests can point it elsewhere
    if not path.exists():
        with _build_lock:
            if not path.exists():
                reset_sandbox(path).close()
    return _connect(path, write)


def reset_sandbox(path=None):
    """Rebuild the db from schema.sql, import quotes and saved price csvs, seed the sample order."""
    path = Path(path or DB_PATH)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".building")
    tmp.unlink(missing_ok=True)
    db = _connect(tmp, write=True)
    db.executescript((BACKEND / "schema.sql").read_text())
    import_csv(db)
    load_prices(db)
    db.execute(
        "INSERT INTO orders (part_type, qty_accepted_needed, due_days, status, is_sample)"
        " VALUES ('frame', 500, 30, 'open', 1)"
    )
    db.commit()
    os.replace(tmp, path)  # readers never see a half-built db
    return db
