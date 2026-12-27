"""Menu prices at other Los Angeles dumpling places, per piece, from data/competitors.json."""
import json
from pathlib import Path
from statistics import median

import cost

PATH = Path(__file__).resolve().parent.parent / "data" / "competitors.json"


def compare(rows, price):
    """The median price per piece, and where ours ranks from the cheapest up. Only jiaozi: a soup dumpling is a
    different, dearer thing. Rank is None without a menu price."""
    each = [r["price"] / r["pieces"] for r in rows if r["dumpling"] == "jiaozi"]
    return {"median_per_piece": median(each) if each else None, "menu_price": price, "of": len(each) + 1,
            "rank": None if price is None else 1 + sum(p < price for p in each)}


def run():
    rows = json.loads(PATH.read_text())
    return {"competitors": rows, **compare(rows, cost._filled(None)["menu_price_per_dumpling"])}
