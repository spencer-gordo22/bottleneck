import sqlite3
from pathlib import Path

from import_quotes import import_csv

BACKEND = Path(__file__).resolve().parent
DB_PATH = BACKEND.parent / "data" / "bottleneck.db"


def get_db(write=False, path=None):
    path = path or DB_PATH  # read at call time so tests can point it elsewhere
    uri = f"file:{path}" + ("" if write else "?mode=ro")
    db = sqlite3.connect(uri, uri=True)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db


def reset_sandbox(path=None):
    """Rebuild the db from schema.sql, import quotes, seed the sample order."""
    path = path or DB_PATH
    Path(path).unlink(missing_ok=True)
    db = get_db(write=True, path=path)
    db.executescript((BACKEND / "schema.sql").read_text())
    import_csv(db)
    db.execute(
        "INSERT INTO orders (part_type, qty_accepted_needed, due_days, status, is_sample)"
        " VALUES ('frame', 500, 30, 'open', 1)"
    )
    db.commit()
    return db


def cleanup_old_sandboxes():
    pass


def rebuild():
    pass
