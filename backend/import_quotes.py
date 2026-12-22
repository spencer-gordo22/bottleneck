import csv
import json
import sys
from pathlib import Path

CSV_PATH = Path(__file__).resolve().parent.parent / "data" / "listings_1688.csv"


def parse_tiers(raw):
    """'qty:price|qty:price' -> [{"qty": int, "price": float}] sorted by qty. '' -> []."""
    raw = (raw or "").strip()
    if not raw:
        return []
    tiers = []
    for part in raw.split("|"):
        qty, sep, price = part.partition(":")
        if not sep:
            raise ValueError(f"bad price tier {part!r} in {raw!r}")
        try:
            tiers.append({"qty": int(qty), "price": float(price)})
        except ValueError:
            raise ValueError(f"bad price tier {part!r} in {raw!r}") from None
    return sorted(tiers, key=lambda t: t["qty"])


def parse_flags(raw):
    return [f.strip() for f in (raw or "").split(";") if f.strip()]


def row_to_quote(row):
    notes = {
        "flags": parse_flags(row.get("flags")),
        "province": row.get("province") or None,
        "title": row.get("title") or None,
        "url": row.get("url") or None,
        "search_query": row.get("search_query") or None,
    }
    return {
        "offer_id": row["offer_id"],
        "supplier": row.get("supplier") or None,
        "city": row.get("city") or None,
        "part_type": row.get("part_type") or None,
        "material": row.get("material_hint") or None,
        "price_tiers_json": json.dumps(parse_tiers(row.get("price_tiers"))),
        "notes": json.dumps(notes, ensure_ascii=False),
    }


def import_csv(db, path=CSV_PATH):
    """Load listings into supplier_quotes; moq/lead/landed cost stay null until verified by hand."""
    with open(path, encoding="utf-8-sig", newline="") as f:
        quotes = [row_to_quote(r) for r in csv.DictReader(f)]
    db.executemany(
        "INSERT INTO supplier_quotes (offer_id, supplier, city, part_type, material, price_tiers_json, notes)"
        " VALUES (:offer_id, :supplier, :city, :part_type, :material, :price_tiers_json, :notes)",
        quotes,
    )
    db.commit()
    return len(quotes)


if __name__ == "__main__":
    from db import get_db

    print(import_csv(get_db(write=True), sys.argv[1] if len(sys.argv) > 1 else CSV_PATH), "quotes imported")
