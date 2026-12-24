"""The shop as objects with properties. Seeded from data/assumptions.json and the saved price csvs."""
import json

import cost
import db as dbmod
import import_prices
from errors import ApiError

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
# the one object each assumption describes. the recipe grams are on the recipe's uses links instead (GRAMS)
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

GRAMS = {"pork_g": "pork", "wrapper_g": "flour", "cabbage_g": "cabbage", "other_filling_g": "other_filling"}

# a value a decision set (source "decision #N") is kept when the file is copied in again
UPSERT = """INSERT INTO object_properties (object_type, object_id, key, value, unit, source, kind)
VALUES (?, ?, ?, ?, ?, ?, ?)
ON CONFLICT DO UPDATE SET value = excluded.value, unit = excluded.unit, source = excluded.source, kind = excluded.kind
WHERE source NOT LIKE 'decision #%'"""
LINK = """INSERT INTO links (from_type, from_id, link_name, to_type, to_id, properties) VALUES (?, ?, ?, ?, ?, ?)
ON CONFLICT DO UPDATE SET properties = excluded.properties
WHERE json_extract(properties, '$.source') IS NULL OR json_extract(properties, '$.source') NOT LIKE 'decision #%'"""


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
    db.executemany(LINK, links(a))


def links(a):
    import actions  # here, not at the top: actions imports db, which imports this module
    out = [("recipe", "house", "uses", "ingredient", i, json.dumps(
        {"grams": a[k]["value"], "key": k, "unit": a[k]["unit"], "source": a[k]["source"], "kind": a[k]["kind"]}))
        for k, i in GRAMS.items()]
    priced_by = {"pork": cost.PORK, "flour": cost.FLOUR, "cabbage": cost.CABBAGE}
    out += [("ingredient", i, "priced_by", "price_series", s, "{}") for i, s in priced_by.items()]
    out += [("ingredient", i, "bought_from", "supplier", "ingredients", "{}") for i in NAMES["ingredient"]]
    out += [("supplier", "frozen", "sells", "dumpling", "frozen", "{}")]
    out += [("role", r, "can_do", "action", act, "{}") for act, roles in actions.ALLOWED.items() for r in sorted(roles)]
    return out


# what each kind of object can be acted on with (the panel's buttons); propose_change is in the decisions section
ACTIONS_FOR = {
    "ingredient": ["order_supplies", "change_recipe"],
    "recipe": ["change_recipe"],
    "supplier": ["switch_mode"],
    "station": ["buy_machine"],
    "price_series": ["respond_to_shock"],
}
STOCKED = ("pork", "flour", "cabbage")  # ingredients with an on-hand amount to order more of
# the price series each scenario shock moves
SHOCK_SERIES = {"pork": "APU0000FD4101", "flour": "APU0000701111", "cabbage": "WPU01130211", "gas": "GASREGW"}


def _read(fn):
    conn = dbmod.get_db()
    try:
        return fn(conn)
    finally:
        conn.close()


def types():
    return _read(lambda db: {"types": [dict(r) for r in db.execute(
        "SELECT type, COUNT(*) AS count FROM objects GROUP BY type ORDER BY MIN(rowid)")]})


def of_type(t):
    got = _read(lambda db: [dict(r) for r in db.execute("SELECT type, id, name FROM objects WHERE type = ? ORDER BY rowid", (t,))])
    if not got:
        raise ApiError(f"no objects of type {t!r}", 404)
    return {"type": t, "objects": got}


def _actions(t, i, role):
    import actions
    if role is not None and role not in actions.ROLES:
        raise ApiError(f"unknown role {role!r}")
    names = ACTIONS_FOR.get(t, [])
    if t == "ingredient" and i not in STOCKED:
        names = [a for a in names if a != "order_supplies"]
    if t == "station" and i != "fold":
        names = []
    if t == "price_series" and i not in SHOCK_SERIES.values():
        names = []
    return [{"action": a, "roles": sorted(actions.ALLOWED[a]), "allowed": None if role is None else role in actions.ALLOWED[a]}
            for a in names]


def one(t, i, role=None):
    """An object with its properties and sources, links both ways, and the actions on it a role can take."""
    acts = _actions(t, i, role)

    def go(db):
        o = db.execute("SELECT type, id, name FROM objects WHERE type = ? AND id = ?", (t, i)).fetchone()
        if o is None:
            raise ApiError(f"no {t} {i!r}", 404)
        props = [{**dict(r), "value": json.loads(r["value"])} for r in db.execute(
            "SELECT key, value, unit, source, kind FROM object_properties WHERE object_type = ? AND object_id = ? ORDER BY rowid",
            (t, i))]
        out = db.execute("""SELECT l.link_name, l.to_type AS type, l.to_id AS id, o.name, l.properties FROM links l
            LEFT JOIN objects o ON o.type = l.to_type AND o.id = l.to_id
            WHERE l.from_type = ? AND l.from_id = ? ORDER BY l.rowid""", (t, i))
        into = db.execute("""SELECT l.link_name, l.from_type AS type, l.from_id AS id, o.name, l.properties FROM links l
            LEFT JOIN objects o ON o.type = l.from_type AND o.id = l.from_id
            WHERE l.to_type = ? AND l.to_id = ? ORDER BY l.rowid""", (t, i))
        links = lambda rows: [{**dict(r), "properties": json.loads(r["properties"])} for r in rows]  # noqa: E731
        return {**dict(o), "properties": props, "links_out": links(out), "links_in": links(into), "actions": acts}
    return _read(go)
