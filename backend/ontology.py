"""The shop as objects with properties. Seeded from data/assumptions.json and the saved price csvs."""
import json

import cost
import import_prices

NAMES = {
    "shop": {"shop": "Your shop"},
    "ingredient": {"pork": "Pork", "flour": "Flour", "cabbage": "Cabbage", "other_filling": "Other filling"},
    "recipe": {"house": "House dumpling"},
    "supplier": {"frozen": "Frozen dumpling supplier", "ingredients": "Ingredient supplier"},
    "dumpling": {"frozen": "Frozen dumpling"},
    "station": {"fold": "Fold", "steam": "Steam", "serve": "Serve"},
    "price_series": {"APU0000FD4101": "Pork price", "APU0000701111": "Flour price", "APU0000703112": "Ground beef price",
                     "WPU01130211": "Cabbage price index", "GASREGW": "Gas price"},
    "role": {"owner": "Owner", "kitchen_manager": "Kitchen manager", "prep_cook": "Prep cook"},
}
# the one object each assumption describes. the recipe grams (cost.RECIPE_KEYS[:4]) are not here
HOME = {key: (t, i) for t, i, keys in [
    ("shop", "shop", ["qty_per_day", "open_days_per_week", "open_days_per_year", "rent_energy_per_day",
                      "menu_price_per_dumpling", "delivery_miles", "truck_mpg", "orders_per_hour", "dumplings_per_order"]),
    ("ingredient", "pork", ["inventory_pork_lbs"]),
    ("ingredient", "flour", ["inventory_flour_lbs"]),
    ("ingredient", "cabbage", ["inventory_cabbage_lbs", "cabbage_usd_per_lb"]),
    ("ingredient", "other_filling", ["other_filling_usd_per_lb"]),
    ("recipe", "house", ["min_pork_share", "waste_pct"]),
    ("supplier", "frozen", ["buy_case_price", "buy_case_count", "buy_case_price_date", "buy_deliveries_per_week",
                            "passthrough_pct", "passthrough_lag_months"]),
    ("supplier", "ingredients", ["make_deliveries_per_week"]),
    ("dumpling", "frozen", ["buy_dumpling_g"]),
    ("station", "fold", ["fold_rate_per_hr", "wage_hr", "learning_rate", "first_batch", "fold_cv_hand", "fold_cv_machine",
                         "machine_price", "machine_rate_per_hr", "machine_life_years"]),
    ("station", "steam", ["steamer_capacity", "steam_minutes", "steam_max_wait_minutes"]),
    ("station", "serve", ["serve_minutes_per_order", "serve_cv"]),
] for key in keys}

# a value a decision set (source "decision #N") is kept when the file is copied in again
UPSERT = """INSERT INTO object_properties (object_type, object_id, key, value, unit, source, kind)
VALUES (?, ?, ?, ?, ?, ?, ?)
ON CONFLICT DO UPDATE SET value = excluded.value, unit = excluded.unit, source = excluded.source, kind = excluded.kind
WHERE source NOT LIKE 'decision #%'"""


def seed(db):
    """Add the objects and copy every value in from assumptions.json and the latest saved price. Safe to rerun."""
    a = json.loads(cost.ASSUMPTIONS_PATH.read_text())
    db.executemany("INSERT OR IGNORE INTO objects (type, id, name) VALUES (?, ?, ?)",
                   [(t, i, n) for t, ids in NAMES.items() for i, n in ids.items()])
    props = [(t, i, k, json.dumps(a[k]["value"]), a[k]["unit"], a[k]["source"], a[k]["kind"]) for k, (t, i) in HOME.items()]
    for s, unit in import_prices.SERIES.items():
        r = db.execute("SELECT date, value FROM price_series WHERE series = ? ORDER BY date DESC LIMIT 1", (s,)).fetchone()
        if r:
            props.append(("price_series", s, "latest_price", json.dumps(r[1]), unit,
                          f"saved fred csv data/prices/{s}.csv, {r[0]}", "sourced"))
    db.executemany(UPSERT, props)
