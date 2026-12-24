import json
import sys
from datetime import date
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import competitors  # noqa: E402
from app import app  # noqa: E402
from test_actions import VALUES, assume, shop  # noqa: E402,F401  autouse: fresh db, made-up values


def row(price, pieces=1, dumpling="jiaozi"):  # made-up
    return {"price": price, "pieces": pieces, "dumpling": dumpling}


def test_every_price_says_where_it_is_from():
    for r in json.loads(competitors.PATH.read_text()):
        assert set(r) - {"status"} == {"name", "city", "item", "pieces", "price", "per_piece", "dumpling", "kind", "url", "read"}
        assert r["per_piece"] == round(r["price"] / r["pieces"], 2) and r["dumpling"] in ("jiaozi", "soup dumpling")
        assert r["kind"] == "sourced" and r["url"].startswith("https://") and date.fromisoformat(r["read"])


def test_median_and_rank_per_piece():
    rows = [row(12, 10), row(10, 5), row(4, 2), row(99, dumpling="soup dumpling")]  # 1.2, 2, 2 a piece; soup left out
    assert competitors.compare(rows, 1.5) == {"median_per_piece": 2, "menu_price": 1.5, "rank": 2, "of": 4}
    assert competitors.compare(rows[:2], 1)["median_per_piece"] == pytest.approx(1.6)  # an even count: halfway
    assert [competitors.compare(rows, p)["rank"] for p in (1, 2, 3)] == [1, 2, 4]  # 1 = cheapest; a tie takes the better place


def test_nothing_to_compare():
    assert competitors.compare([row(5, dumpling="soup dumpling")], 1) == {"median_per_piece": None, "menu_price": 1, "rank": 1, "of": 1}
    assert competitors.compare([row(5)], None)["rank"] is None


def test_route_uses_the_shops_menu_price(assume):
    assume({**VALUES, "menu_price_per_dumpling": 0.01})  # made-up, under everyone
    r = app.test_client().get("/api/competitors").json
    assert r["ok"] and r["rank"] == 1 and r["menu_price"] == 0.01 and r["median_per_piece"] > 0.01
    assert r["competitors"] == json.loads(competitors.PATH.read_text())
