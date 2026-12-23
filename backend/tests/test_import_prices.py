import sqlite3
import sys
from pathlib import Path

TESTS = Path(__file__).resolve().parent
sys.path.insert(0, str(TESTS.parent))

from import_prices import load_prices  # noqa: E402

FIXTURES = TESTS / "fixtures" / "prices"  # made-up values, not real fred data


def _db():
    db = sqlite3.connect(":memory:")
    db.executescript((TESTS.parent / "schema.sql").read_text())
    return db


def test_load_prices_skips_missing_values_and_sets_unit():
    db = _db()
    assert load_prices(db, FIXTURES) == 2
    rows = db.execute("SELECT series, date, value, unit FROM price_series ORDER BY date").fetchall()
    assert rows == [("APU0000FD4101", "2000-01-01", 1.0, "USD/lb"), ("APU0000FD4101", "2000-04-01", 2.5, "USD/lb")]


def test_load_prices_ignores_series_without_a_file(tmp_path):
    db = _db()
    assert load_prices(db, tmp_path) == 0
