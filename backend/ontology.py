"""The shop as objects with properties and links: the inputs the cost model, scenario and simulator read, and the
shop's current state that actions write. data/assumptions.json and the saved price csvs only seed them."""
import json
from graphlib import CycleError, TopologicalSorter

import cost
import db as dbmod
import import_prices
from errors import ApiError

# what each action is, for its object: name, who can do it, the object types it can change, the station it touches if any,
# and properties in plain words. this only seeds: the permission checks read the can_do and can_approve links (allowed)
ACTIONS = {
    "buy_machine": {
        "name": "Buy a folding machine", "roles": ["owner"],
        "can_change": ["machine", "station", "supplier"], "station": "fold",
        "description": "switches folding from hand to a machine, and from buying frozen to making your own if you want",
        "inputs": "whether to also switch to making your own",
        "rules": "the shop can only have one machine; if it makes its own already, only the machine is bought"},
    "switch_mode": {
        "name": "Switch between making and buying", "roles": ["owner"],
        "can_change": ["supplier"],
        "description": "picks whether you make your dumplings or buy them frozen", "inputs": "make or buy",
        "rules": "has to differ from what you do now"},
    "respond_to_shock": {
        "name": "Respond to the price change", "roles": ["owner"],
        "can_change": ["shop", "supplier", "recipe", "ingredient"],
        "description": "records what you do when prices move, with the next 16 weeks worked out",
        "inputs": "the price changes, and what you'll do: take the hit, raise the menu price, change the recipe, or switch",
        "rules": "taking the hit needs a price that moved; a new menu price has to be higher; a recipe change can't go below the pork rule"},
    "change_recipe": {
        "name": "Change the recipe", "roles": ["kitchen_manager", "owner"],
        "can_change": ["recipe", "ingredient"],
        "description": "changes how much goes into each dumpling",
        "inputs": "new grams of pork, cabbage, flour or other filling",
        "rules": "pork can't go below the pork rule, counted in all the filling by weight, and at least one amount has to change"},
    "change_rule": {
        "name": "Change the pork rule", "roles": ["owner"],
        "can_change": ["rule"],
        "description": "sets the least pork a recipe change can leave in the filling",
        "inputs": "the least pork, as a share of all the filling by weight",
        "rules": "has to be from 0% to 100% and differ from today's; the recipe you have stays, even with less pork than that: only the next change is checked"},
    "order_supplies": {
        "name": "Order supplies", "roles": ["kitchen_manager", "owner"],
        "can_change": ["ingredient"],
        "description": "adds to what you have on hand", "inputs": "pork, flour or cabbage, and how many lb",
        "rules": "has to be more than 0 lb, and what's on hand now has to be filled in"},
    "propose_change": {
        "name": "Suggest a change to the owner", "roles": ["kitchen_manager", "owner", "prep_cook"],
        "can_change": [],
        "description": "asks the owner to do one of the other actions; nothing changes until they approve",
        "inputs": "the action, and whatever that action needs", "rules": "only the owner can approve it or turn it down"},
}
# the work, in order: what each step does, what goes in, what comes out, the station it's done at and the settings that
# time it, which that station holds. dough and filling are done at the folding station, before the folding
STEPS = {
    "order": {
        "name": "Order and receive", "description": "gets the ingredients in, or the frozen dumplings when you buy",
        "in": [], "out": [("ingredient", "pork"), ("ingredient", "flour"), ("ingredient", "cabbage"),
                          ("ingredient", "other_filling"), ("dumpling", "frozen")]},
    "dough": {
        "name": "Make dough", "description": "mixes flour and water into dough for the wrappers",
        "in": [("ingredient", "flour")], "out": [("material", "dough")],
        "station": "fold", "times": ["dough_mix_minutes", "mix_batch_dumplings", "prep_cleanup_minutes_per_day"]},
    "filling": {
        "name": "Prep filling", "description": "mixes the pork, the cabbage and the other filling",
        "in": [("ingredient", "pork"), ("ingredient", "cabbage"), ("ingredient", "other_filling")],
        "out": [("material", "filling")],
        "station": "fold", "times": ["filling_mix_minutes", "mix_batch_dumplings", "prep_cleanup_minutes_per_day"]},
    "fold": {
        "name": "Fold", "description": "wraps the filling in the dough, by hand or by machine",
        "in": [("material", "dough"), ("material", "filling")], "out": [("dumpling", "house")],
        "station": "fold", "times": ["fold_rate_per_hr", "machine_rate_per_hr"]},
    "steam": {
        "name": "Steam", "description": "steams your own dumplings, or the frozen ones when you buy",
        "in": [("dumpling", "house"), ("dumpling", "frozen")], "out": [("material", "steamed")],
        "station": "steam", "times": ["steam_minutes", "steamer_capacity"]},
    "serve": {
        "name": "Serve", "description": "plates an order and hands it over",
        "in": [("material", "steamed")], "out": [("material", "served")],
        "station": "serve", "times": ["serve_minutes_per_order"]},
}
NAMES = {
    "shop": {"shop": "Your shop"},
    "ingredient": {"pork": "Pork", "flour": "Flour", "cabbage": "Cabbage", "other_filling": "Other filling"},
    "recipe": {"house": "House dumpling"},
    "rule": {"min_pork_share": "Pork rule"},
    "supplier": {"frozen": "Frozen dumpling supplier", "ingredients": "Ingredient supplier"},
    "dumpling": {"frozen": "Frozen dumpling", "house": "Your own dumpling"},
    "station": {"fold": "Fold", "steam": "Steam", "serve": "Serve"},
    "price_series": {"APU0000FD4101": "Pork price", "APU0000701111": "Flour price", "APU0000703112": "Ground beef price",
                     "WPU01130211": "Cabbage price index", "APUS49A74714": "Gas price"},
    "role": {"owner": "Owner", "kitchen_manager": "Kitchen manager", "prep_cook": "Prep cook"},
    "action": {a: x["name"] for a, x in ACTIONS.items()},
    "step": {s: x["name"] for s, x in STEPS.items()},
    "material": {"dough": "Dough", "filling": "Filling", "steamed": "Steamed dumplings", "served": "Served order"},
}
# the one object each assumption describes. the recipe grams are on the recipe's requires links instead (GRAMS)
HOME = {key: (t, i) for t, i, keys in [
    ("shop", "shop", ["qty_per_day", "open_days_per_week", "open_days_per_year", "rent_energy_per_day", "shop_lease_per_month",
                      "menu_price_per_dumpling", "delivery_miles", "truck_mpg", "orders_per_hour", "dumplings_per_order",
                      *(f"setup_{x}{end}" for end in ("", "_lean") for x in ("lease_deposit", "buildout", "equipment", "permits", "opening_inventory"))]),
    ("ingredient", "pork", ["inventory_pork_lbs"]),
    ("ingredient", "flour", ["inventory_flour_lbs"]),
    ("ingredient", "cabbage", ["inventory_cabbage_lbs", "cabbage_usd_per_lb"]),
    ("ingredient", "other_filling", ["other_filling_usd_per_lb"]),
    ("recipe", "house", ["dough_water_share", "waste_pct"]),
    ("rule", "min_pork_share", ["min_pork_share"]),
    ("supplier", "frozen", ["buy_case_price", "buy_case_count", "buy_case_price_date", "buy_deliveries_per_week",
                            "passthrough_pct", "passthrough_lag_months"]),
    ("supplier", "ingredients", ["make_deliveries_per_week"]),
    ("dumpling", "frozen", ["buy_dumpling_g"]),
    ("station", "fold", ["fold_rate_per_hr", "folder_day_swing", "wage_hr", "min_shift_hours", "max_shift_hours", "prep_cleanup_minutes_per_day", "folders", "hand_share", "hand_scrap_pct", "machine_scrap_pct", "learning_rate", "first_batch", "fold_cv_new", "fold_cv_hand", "fold_cv_machine",
                         "machine_price", "machine_listing_price", "machine_duty_pct", "machine_freight", "machine_rate_per_hr", "machine_slowest_rate_per_hr", "machine_life_years",
                         "machine_setup_clean_hours_per_day", "machine_maintenance_pct_per_year", "operator_min_shift_hours",
                         "dough_mix_minutes", "filling_mix_minutes", "mix_batch_dumplings"]),
    ("station", "steam", ["steamer_capacity", "steam_minutes", "steam_max_wait_minutes", "steamers", "steamer_price", "steamer_energy_per_day"]),
    ("station", "serve", ["serve_minutes_per_order", "serve_cv"]),
] for key in keys}

GRAMS = {"pork_g": "pork", "wrapper_g": "flour", "cabbage_g": "cabbage", "other_filling_g": "other_filling"}

UPSERT = """INSERT INTO object_properties (object_type, object_id, key, value, unit, source, kind)
VALUES (?, ?, ?, ?, ?, ?, ?)
ON CONFLICT DO UPDATE SET value = excluded.value, unit = excluded.unit, source = excluded.source, kind = excluded.kind"""
LINK = """INSERT INTO links (from_type, from_id, link_name, to_type, to_id, properties) VALUES (?, ?, ?, ?, ?, ?)
ON CONFLICT DO UPDATE SET properties = excluded.properties"""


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
                          f"saved fred csv data/prices/{s}.csv, {r[0]}, {'los angeles' if s == cost.GAS else 'national'}", "sourced"))
    props += [("supplier", i, "active", json.dumps(i == "frozen"), "yes/no", "how the shop starts, before any decision", "my choice")
              for i in NAMES["supplier"]]
    props += [("action", act, k, json.dumps(x[k]), "", "built into the app", "rule")
              for act, x in ACTIONS.items() for k in ("description", "inputs", "rules")]
    props += [("step", s, "description", json.dumps(x["description"]), "", "built into the app", "rule") for s, x in STEPS.items()]
    props += [("step", s, "time", '"not modeled"', "", "built into the app", "rule") for s, x in STEPS.items() if "times" not in x]
    db.executemany(UPSERT, props)
    db.executemany(LINK, links(a))


def links(a):
    out = [("recipe", "house", "requires", "ingredient", i, json.dumps(
        {"grams": a[k]["value"], "key": k, "unit": a[k]["unit"], "source": a[k]["source"], "kind": a[k]["kind"]}))
        for k, i in GRAMS.items()]
    priced_by = {"pork": cost.PORK, "flour": cost.FLOUR, "cabbage": cost.CABBAGE}
    out += [("ingredient", i, "priced_by", "price_series", s, "{}") for i, s in priced_by.items()]
    out += [("step", "order", "pays", "price_series", cost.GAS, "{}")]  # every delivery is a trip
    out += [("supplier", "ingredients", "supplies", "ingredient", i, "{}") for i in NAMES["ingredient"]]
    out += [("supplier", "frozen", "supplies", "dumpling", "frozen", "{}")]
    out += [("shop", "shop", "has_station", "station", s, "{}") for s in NAMES["station"]]
    out += [("station", "fold", "feeds", "station", "steam", "{}"), ("station", "steam", "feeds", "station", "serve", "{}")]
    out += [("recipe", "house", "made_at", "station", "fold", "{}"), ("recipe", "house", "makes", "dumpling", "house", "{}")]
    # settings = the ones this link is about. their values stay on the object that holds them, and one() reads them there
    out += [("dumpling", "house", "has_price", "shop", "shop", json.dumps({"settings": ["menu_price_per_dumpling"]})),
            ("dumpling", "frozen", "has_price", "supplier", "frozen", json.dumps({"settings": ["buy_case_price"]}))]
    out += [("step", s, name, t, i, "{}") for s, x in STEPS.items()
            for name, side in (("consumes", "in"), ("produces", "out")) for t, i in x[side]]
    out += [("step", s, "runs_at", "station", x["station"], json.dumps({"settings": x["times"]}))
            for s, x in STEPS.items() if "station" in x]
    # shown only: no permission is read from can_run (allowed)
    can_run = [(r, s) for r in NAMES["role"] for s in STEPS if (r, s) != ("prep_cook", "order")]
    out += [("role", r, "can_run", "step", s, "{}") for r, s in can_run]
    # a role works at the stations of the steps it can run
    out += [("role", r, "works_at", "station", st, "{}") for r in NAMES["role"] for st in NAMES["station"]
            if any(STEPS[s].get("station") == st for who, s in can_run if who == r)]
    out += [("role", r, "can_do", "action", act, "{}") for act, x in ACTIONS.items() for r in x["roles"]]
    out += [("role", "owner", "can_approve", "action", "propose_change", "{}")]  # or turn down
    out += [("action", act, "can_change", "type", t, "{}") for act, x in ACTIONS.items() for t in x["can_change"]]
    out += [("action", act, "touches", "station", x["station"], "{}") for act, x in ACTIONS.items() if "station" in x]
    out += [("rule", "min_pork_share", "applies_to", "action", "change_recipe", "{}")]
    return out


# what each kind of object can be acted on with (the panel's buttons); propose_change is in the decisions section
ACTIONS_FOR = {
    "ingredient": ["order_supplies", "change_recipe"],
    "recipe": ["change_recipe"],
    "rule": ["change_rule"],
    "supplier": ["switch_mode"],
    "station": ["buy_machine"],
    "price_series": ["respond_to_shock"],
}
STOCKED = ("pork", "flour", "cabbage")  # ingredients with an on-hand amount to order more of
# the price series each scenario shock moves; seasoning and rent have none
SHOCK_SERIES = {"pork": "APU0000FD4101", "flour": "APU0000701111", "cabbage": "WPU01130211", "gas": "APUS49A74714"}


MACHINE = ("machine", "fold_machine")
INSERT_LINK = "INSERT INTO links (from_type, from_id, link_name, to_type, to_id, properties) VALUES (?, ?, ?, ?, ?, ?)"


def record(db, decision_id, action, inputs, changes, before):
    """The decision becomes an object; each change is written to the object holding it, with a changed link to it.
    Returns each object it changed with its old and new values; before is the shop's config until now.
    Runs in the action's transaction, so a failure here also undoes the log row."""
    d, src = str(decision_id), f"decision #{decision_id}"
    db.execute("INSERT INTO objects (type, id, name) VALUES ('decision', ?, ?)", (d, f"#{d} {action.replace('_', ' ')}"))
    touched = {}
    for k, v in changes.items():
        if k in GRAMS:
            db.execute("""UPDATE links SET properties = json_set(properties, '$.grams', json(?), '$.source', ?, '$.kind', 'decided')
                          WHERE from_type = 'recipe' AND from_id = 'house' AND link_name = 'requires' AND to_id = ?""",
                       (json.dumps(v), src, GRAMS[k]))  # as json text: some sqlite versions round a bound float
            targets = [("recipe", "house"), ("ingredient", GRAMS[k])]
        elif k in HOME:
            db.execute("UPDATE object_properties SET value = ?, source = ?, kind = 'decided' "
                       "WHERE object_type = ? AND object_id = ? AND key = ?", (json.dumps(v), src, *HOME[k], k))
            targets = [HOME[k]]
        elif k == "mode":
            targets = [("supplier", "frozen"), ("supplier", "ingredients")]
            for t, i in targets:
                db.execute("""INSERT INTO object_properties (object_type, object_id, key, value, unit, source, kind)
                              VALUES (?, ?, 'active', ?, 'yes/no', ?, 'decided') ON CONFLICT DO UPDATE
                              SET value = excluded.value, source = excluded.source, kind = excluded.kind""",
                           (t, i, json.dumps(v == ("buy" if i == "frozen" else "make")), src))
        elif k == "labor_mode" and v == "machine":
            db.execute("INSERT INTO objects (type, id, name) VALUES (?, ?, 'Dumpling machine')", MACHINE)
            db.execute(INSERT_LINK, (*MACHINE, "installed_at", "station", "fold", "{}"))
            targets = [MACHINE, ("station", "fold")]
        else:
            raise ValueError(f"no object holds {k!r}={v!r}")
        for t in targets:
            touched.setdefault(t, []).append(k)
    links = [("decision", d, "changed", t, i, json.dumps({"keys": ks})) for (t, i), ks in touched.items()]
    if action == "respond_to_shock":
        links += [("decision", d, "responds_to", "price_series", SHOCK_SERIES[s], json.dumps({"shock": x}))
                  for s, x in (inputs.get("shocks") or {}).items() if x and s in SHOCK_SERIES]
    db.executemany(INSERT_LINK, links)
    return [{"type": t, "id": i, "name": db.execute("SELECT name FROM objects WHERE type = ? AND id = ?", (t, i)).fetchone()[0],
             "values": [{"key": k, "old": before.get(k), "new": changes[k]} for k in ks]} for (t, i), ks in touched.items()]


def assumptions(db):
    """Every model input as {value, unit, source, kind}, read from the objects; the recipe grams from the requires links."""
    out = {k: {"value": json.loads(v), "unit": u, "source": src, "kind": kind}
           for k, v, u, src, kind, t, i in db.execute(
               "SELECT key, value, unit, source, kind, object_type, object_id FROM object_properties")
           if HOME.get(k) == (t, i)}
    for (p,) in db.execute("SELECT properties FROM links WHERE from_type = 'recipe' AND link_name = 'requires'"):
        p = json.loads(p)
        out[p["key"]] = {"value": p["grams"], "unit": p["unit"], "source": p["source"], "kind": p["kind"]}
    return out


def config(db):
    """The shop's values now, from the objects: every assumption key, plus mode and labor_mode once decided."""
    out = {k: a["value"] for k, a in assumptions(db).items()}
    active = [i for (i,) in db.execute("SELECT object_id FROM object_properties WHERE object_type = 'supplier' "
                                      "AND key = 'active' AND value = 'true'")]
    if active:
        out["mode"] = "buy" if active == ["frozen"] else "make"
    if db.execute("SELECT 1 FROM objects WHERE type = ? AND id = ?", MACHINE).fetchone():
        out["labor_mode"] = "machine"
    return out


def station_order(db):
    """The shop's stations in the order work moves through them: from the one nothing feeds, along the feeds links."""
    def broken(why):
        return ApiError(f"the stations don't make one chain: {why}")
    stations = [s for (s,) in db.execute("SELECT to_id FROM links WHERE from_type = 'shop' AND link_name = 'has_station' ORDER BY rowid")]
    feeds = [(a, b) for a, b in db.execute("SELECT from_id, to_id FROM links WHERE link_name = 'feeds' ORDER BY rowid")
             if a in stations and b in stations]
    if not stations:
        raise broken("the shop has no stations")
    fed_by = {s: [a for a, b in feeds if b == s] for s in stations}
    try:
        order = list(TopologicalSorter(fed_by).static_order())
    except CycleError as e:
        raise broken(f"{' feeds '.join(e.args[1])}, a loop") from None
    for s in stations:
        to = [b for a, b in feeds if a == s]
        if len(to) > 1:
            raise broken(f"{s} feeds both {' and '.join(to)}")
        if len(fed_by[s]) > 1:
            raise broken(f"{s} is fed by both {' and '.join(fed_by[s])}")
    first = [s for s in stations if not fed_by[s]]
    if len(first) > 1:
        raise broken(f"nothing feeds {' or '.join(first)}, and only one can come first")
    return order


def _read(fn):
    conn = dbmod.get_db()
    try:
        return fn(conn)
    finally:
        conn.close()


def types():
    """Every kind of object with its objects, in the order they were made: the page asks once, not once more for each kind."""
    kinds = {}
    for r in _read(lambda db: [dict(r) for r in db.execute("SELECT type, id, name FROM objects ORDER BY rowid")]):
        kinds.setdefault(r["type"], []).append(r)
    return {"types": [{"type": t, "count": len(objects), "objects": objects} for t, objects in kinds.items()]}


def of_type(t):
    got = _read(lambda db: [dict(r) for r in db.execute("SELECT type, id, name FROM objects WHERE type = ? ORDER BY rowid", (t,))])
    if not got:
        raise ApiError(f"no objects of type {t!r}", 404)
    return {"type": t, "objects": got}


def allowed(db, action, link="can_do"):
    """The roles with this link to this action. No link, no permission."""
    return {r for (r,) in db.execute("SELECT from_id FROM links WHERE from_type = 'role' AND link_name = ? "
                                     "AND to_type = 'action' AND to_id = ?", (link, action))}


def _actions(db, t, i, role):
    if role is not None and role not in NAMES["role"]:
        raise ApiError(f"unknown role {role!r}")
    names = ACTIONS_FOR.get(t, [])
    if t == "ingredient" and i not in STOCKED:
        names = [a for a in names if a != "order_supplies"]
    if t == "station" and i != "fold":
        names = []
    if t == "price_series" and i not in SHOCK_SERIES.values():
        names = []
    who = {a: allowed(db, a) for a in names}
    return [{"action": a, "roles": sorted(who[a]), "allowed": None if role is None else role in who[a]} for a in names]


def one(t, i, role=None):
    """An object with its properties and sources, links both ways, and the actions on it a role can take."""
    def go(db):
        acts = _actions(db, t, i, role)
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
        out, known = links(out), assumptions(db)
        props += [{"key": k, **known[k]} for x in out for k in x["properties"].get("settings", [])]
        history = [{**dict(r), "properties": json.loads(r["properties"])} for r in db.execute(
            """SELECT d.id, d.action, d.role, d.at, d.reason, d.status, l.link_name, l.properties FROM links l
               JOIN decisions d ON d.id = CAST(l.from_id AS INTEGER)
               WHERE l.from_type = 'decision' AND l.to_type = ? AND l.to_id = ? ORDER BY d.id DESC""", (t, i))]
        got = {**dict(o), "properties": props, "links_out": out, "links_in": links(into), "actions": acts,
               "history": history}
        if t == "station":
            names = dict(db.execute("SELECT id, name FROM objects WHERE type = 'station'").fetchall())
            try:
                got["order"] = [{"type": t, "id": s, "name": names[s]} for s in station_order(db)]
            except ApiError:
                pass  # the links don't make one chain: the rest of the panel still opens
        return got
    return _read(go)
