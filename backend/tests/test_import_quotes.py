import json
import sqlite3
import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND))

from import_quotes import import_csv, parse_flags, parse_tiers  # noqa: E402

HEADER = "offer_id,part_type,search_query,supplier,province,city,material_hint,price_tiers,tier_count,flags,title,url\n"


def test_parse_tiers_multi_sorted_and_whitespace():
    assert parse_tiers(" 100:9.5|10:12 ") == [{"qty": 10, "price": 12.0}, {"qty": 100, "price": 9.5}]


def test_parse_tiers_single():
    assert parse_tiers("2:99") == [{"qty": 2, "price": 99.0}]


@pytest.mark.parametrize("raw", ["", "   ", None])
def test_parse_tiers_empty_returns_empty_list(raw):
    assert parse_tiers(raw) == []


@pytest.mark.parametrize("raw", ["10", "10:abc", "x:1", "10:1|", "10:1||20:2"])
def test_parse_tiers_malformed_raises(raw):
    with pytest.raises(ValueError):
        parse_tiers(raw)


def test_parse_flags():
    assert parse_flags("bait_price; sponsored;") == ["bait_price", "sponsored"]
    assert parse_flags("") == []


def make_db():
    db = sqlite3.connect(":memory:")
    db.row_factory = sqlite3.Row
    db.executescript((BACKEND / "schema.sql").read_text())
    return db


def test_import_csv_maps_columns_and_flags(tmp_path):
    csv_path = tmp_path / "l.csv"
    # BOM on purpose: real export has one
    csv_path.write_text(
        "\ufeff" + HEADER
        + "111,frame,q1,SupA,ProvA,CityA,3k,1:10|50:8,2,bait_price;single_tier,T1,http://a\n"
        + "222,tube,q2,SupB,ProvB,CityB,,,0,,T2,http://b\n",
        encoding="utf-8",
    )
    db = make_db()
    assert import_csv(db, csv_path) == 2

    a, b = db.execute("SELECT * FROM supplier_quotes ORDER BY offer_id").fetchall()
    assert a["offer_id"] == "111" and a["city"] == "CityA" and a["material"] == "3k"
    assert json.loads(a["price_tiers_json"]) == [{"qty": 1, "price": 10.0}, {"qty": 50, "price": 8.0}]
    assert json.loads(a["notes"]) == {
        "flags": ["bait_price", "single_tier"], "province": "ProvA",
        "title": "T1", "url": "http://a", "search_query": "q1",
    }
    assert (a["moq"], a["lead_days"], a["landed_cost_low"], a["landed_cost_high"]) == (None,) * 4
    assert (a["verified"], a["frozen"]) == (0, 0)

    assert b["material"] is None
    assert json.loads(b["price_tiers_json"]) == []
    assert json.loads(b["notes"])["flags"] == []
