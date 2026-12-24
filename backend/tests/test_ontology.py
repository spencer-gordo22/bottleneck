import json
import sys
from pathlib import Path

import pytest

TESTS = Path(__file__).resolve().parent
sys.path.insert(0, str(TESTS.parent))

import cost  # noqa: E402
import db as dbmod  # noqa: E402
import import_prices  # noqa: E402
import ontology  # noqa: E402

GRAMS = cost.RECIPE_KEYS[:4]  # pork_g, cabbage_g, wrapper_g, other_filling_g: on the recipe's links, not properties


@pytest.fixture
def fake(tmp_path, monkeypatch):
    """Made-up assumptions (key i gets value i and source "made-up i") and the made-up pork csv, then a fresh db."""
    a = json.loads(cost.ASSUMPTIONS_PATH.read_text())
    for i, v in enumerate(a.values()):
        v.update(value=i, source=f"made-up {i}", kind="assumed")
    p = tmp_path / "assumptions.json"
    p.write_text(json.dumps(a))
    monkeypatch.setattr(cost, "ASSUMPTIONS_PATH", p)
    monkeypatch.setattr(import_prices, "PRICES_DIR", TESTS / "fixtures" / "prices")
    monkeypatch.setattr(dbmod, "DB_PATH", tmp_path / "t.db")
    dbmod.reset_sandbox().close()
    return a


def rows(sql, *args):
    conn = dbmod.get_db()
    try:
        return [tuple(r) for r in conn.execute(sql, args)]
    finally:
        conn.close()


def test_every_assumption_has_one_home():
    real = json.loads(cost.ASSUMPTIONS_PATH.read_text())
    assert set(ontology.HOME) | set(GRAMS) == set(real) and not set(ontology.HOME) & set(GRAMS)
    assert all(i in ontology.NAMES[t] for t, i in ontology.HOME.values())


def test_seed_makes_the_objects(fake):
    got = rows("SELECT type, id, name FROM objects")
    assert sorted(got) == sorted((t, i, n) for t, ids in ontology.NAMES.items() for i, n in ids.items())
    assert {i for (i,) in rows("SELECT id FROM objects WHERE type = 'price_series'")} == set(import_prices.SERIES)
    assert {i for (i,) in rows("SELECT id FROM objects WHERE type = 'role'")} == {"owner", "kitchen_manager", "prep_cook"}


def test_seed_copies_every_value_with_its_source(fake):
    got = {r[0]: list(r[1:]) for r in rows("SELECT key, value, unit, source, kind "
                                           "FROM object_properties WHERE object_type <> 'price_series'")}
    assert set(got) == set(ontology.HOME)
    for k in ontology.HOME:
        assert got[k] == [json.dumps(fake[k]["value"]), fake[k]["unit"], fake[k]["source"], "assumed"]
    t, i = ontology.HOME["inventory_pork_lbs"]
    assert (t, i) == ("ingredient", "pork")


def test_seed_takes_the_latest_saved_price(fake):
    # the made-up pork csv's last value is 2.5 on 2000-04-01; the other series have no csv here
    assert rows("SELECT object_id, value, unit, kind FROM object_properties WHERE object_type = 'price_series'") == [
        ("APU0000FD4101", "2.5", "USD/lb", "sourced")]
    (src,) = rows("SELECT source FROM object_properties WHERE key = 'latest_price'")[0]
    assert "APU0000FD4101.csv" in src and "2000-04-01" in src


def test_reseed_updates_file_values_but_keeps_decided_ones(fake):
    conn = dbmod.get_db(write=True)
    with conn:
        conn.execute("UPDATE object_properties SET value = '99', source = 'decision #3' WHERE key = 'qty_per_day'")
        conn.execute("UPDATE object_properties SET value = '98' WHERE key = 'wage_hr'")
        ontology.seed(conn)
    conn.close()
    values = dict(rows("SELECT key, value FROM object_properties"))
    assert values["qty_per_day"] == "99" and values["wage_hr"] == json.dumps(fake["wage_hr"]["value"])
    assert len(rows("SELECT * FROM objects")) == sum(map(len, ontology.NAMES.values()))  # no duplicates
