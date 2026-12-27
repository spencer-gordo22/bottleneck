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
from errors import ApiError  # noqa: E402

import actions  # noqa: E402
from test_actions import ALLOWED  # noqa: E402

GRAMS = ontology.GRAMS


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
    dbmod.build()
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
                                           "FROM object_properties WHERE object_type NOT IN ('price_series', 'action', 'step') AND key <> 'active'")}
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


def test_reseed_copies_the_file_in_again(fake):
    conn = dbmod.get_db(write=True)
    with conn:
        conn.execute("UPDATE object_properties SET value = '98' WHERE key = 'wage_hr'")
        conn.execute("UPDATE links SET properties = json_set(properties, '$.grams', 6) WHERE to_id = 'flour' AND link_name = 'requires'")
        links = conn.execute("SELECT COUNT(*) FROM links").fetchone()[0]
        ontology.seed(conn)
    conn.close()
    assert dict(rows("SELECT key, value FROM object_properties"))["wage_hr"] == json.dumps(fake["wage_hr"]["value"])
    grams = {i: json.loads(p)["grams"] for i, p in rows("SELECT to_id, properties FROM links WHERE link_name = 'requires'")}
    assert grams["flour"] == fake["wrapper_g"]["value"]
    assert len(rows("SELECT * FROM objects")) == sum(map(len, ontology.NAMES.values()))  # no duplicates
    assert len(rows("SELECT * FROM links")) == links


def test_seeded_links(fake):
    got = rows("SELECT from_type, from_id, link_name, to_type, to_id FROM links WHERE link_name NOT IN ('can_do', 'can_run', 'can_change', 'requires') "
               "AND from_type <> 'step'")
    assert sorted(got) == sorted([
        ("ingredient", "pork", "priced_by", "price_series", "APU0000FD4101"),
        ("ingredient", "flour", "priced_by", "price_series", "APU0000701111"),
        ("ingredient", "cabbage", "priced_by", "price_series", "WPU01130211"),
        *[("supplier", "ingredients", "supplies", "ingredient", i) for i in ("pork", "flour", "cabbage", "other_filling")],
        ("supplier", "frozen", "supplies", "dumpling", "frozen"),
        *[("shop", "shop", "has_station", "station", s) for s in ("fold", "steam", "serve")],
        ("station", "fold", "feeds", "station", "steam"), ("station", "steam", "feeds", "station", "serve"),
        ("recipe", "house", "made_at", "station", "fold"), ("recipe", "house", "makes", "dumpling", "house"),
        ("role", "owner", "can_approve", "action", "propose_change"), ("action", "buy_machine", "touches", "station", "fold"),
        ("rule", "min_pork_share", "applies_to", "action", "change_recipe"),
        *[("role", r, "works_at", "station", s) for r in ("owner", "kitchen_manager", "prep_cook") for s in ("fold", "steam", "serve")],
        ("dumpling", "house", "has_price", "shop", "shop"), ("dumpling", "frozen", "has_price", "supplier", "frozen"),
    ])
    assert rows("SELECT from_id, to_id FROM links WHERE from_type = 'step' AND link_name = 'pays'") == [("order", "APUS49A74714")]
    links = {r[0]: json.loads(r[1]) for r in rows("SELECT to_id, properties FROM links WHERE link_name = 'requires'")}
    assert set(links) == {"pork", "flour", "cabbage", "other_filling"}
    for k, i in GRAMS.items():
        assert links[i] == {"grams": fake[k]["value"], "key": k, "unit": fake[k]["unit"], "source": fake[k]["source"],
                            "kind": "assumed"}
    # every link but can_change (which points at a type) points at an object that exists
    assert not rows("SELECT * FROM links l WHERE link_name <> 'can_change' AND NOT EXISTS "
                    "(SELECT 1 FROM objects o WHERE o.type = l.to_type AND o.id = l.to_id)")


def order_with(feeds, stations=("fold", "steam", "serve")):
    """The station order in a shop with these stations and feeds links only."""
    conn = dbmod.get_db(write=True)
    try:
        conn.execute("DELETE FROM links WHERE link_name IN ('has_station', 'feeds')")
        conn.executemany(ontology.INSERT_LINK, [("shop", "shop", "has_station", "station", s, "{}") for s in stations]
                         + [("station", a, "feeds", "station", b, "{}") for a, b in feeds])
        return ontology.station_order(conn)
    finally:
        conn.close()  # not committed, so the next call starts from the seed


def test_station_order_follows_the_feeds_links(fake):
    conn = dbmod.get_db()
    assert ontology.station_order(conn) == ["fold", "steam", "serve"]
    conn.close()
    assert order_with([("steam", "fold"), ("serve", "steam")]) == ["serve", "steam", "fold"]
    assert order_with([("steam", "serve"), ("serve", "fold")]) == ["steam", "serve", "fold"]
    assert order_with([], ["steam"]) == ["steam"]
    assert order_with([("fold", "steam"), ("fold", "serve")], ["fold", "serve"]) == ["fold", "serve"]  # steam isn't the shop's


@pytest.mark.parametrize("feeds, stations, why", [
    ([("fold", "steam")], ("fold", "steam", "serve"), "nothing feeds fold or serve, and only one can come first"),
    ([], ("fold", "steam", "serve"), "nothing feeds fold or steam or serve"),
    ([("fold", "steam"), ("steam", "fold")], ("fold", "steam"), r"(fold feeds steam feeds fold|steam feeds fold feeds steam), a loop"),
    ([("steam", "serve"), ("serve", "steam")], ("fold", "steam", "serve"), "a loop"),
    ([("fold", "fold")], ("fold",), "fold feeds fold, a loop"),
    ([("fold", "steam"), ("fold", "serve")], ("fold", "steam", "serve"), "fold feeds both steam and serve"),
    ([("fold", "serve"), ("steam", "serve")], ("fold", "steam", "serve"), "serve is fed by both fold and steam"),
    ([("fold", "steam"), ("steam", "serve"), ("fold", "serve")], ("fold", "steam", "serve"), "fold feeds both steam and serve"),
    ([], (), "the shop has no stations"),
])
def test_station_order_says_what_breaks_the_chain(fake, feeds, stations, why):
    with pytest.raises(ApiError, match=f"the stations don't make one chain: .*{why}"):
        order_with(feeds, stations)


def test_roles_can_do_what_the_server_allows(fake):
    got = rows("SELECT from_id, to_id FROM links WHERE link_name = 'can_do' AND to_type = 'action'")
    assert sorted(got) == sorted((r, a) for a, roles in ALLOWED.items() for r in roles)
    assert ("prep_cook", "buy_machine") not in got and ("prep_cook", "propose_change") in got


@pytest.fixture
def client(fake):
    from app import app
    return app.test_client()


def test_types_route_counts_and_lists_each_type(client):
    r = client.get("/api/objects").json
    assert r["ok"] and r["types"][0] == {"type": "shop", "count": 1, "objects": [{"type": "shop", "id": "shop", "name": ontology.NAMES["shop"]["shop"]}]}
    assert all(t["objects"] == client.get(f"/api/objects/{t['type']}").json["objects"] for t in r["types"])
    assert {t["type"]: t["count"] for t in r["types"]} == {t: len(ids) for t, ids in ontology.NAMES.items()}


def test_type_route_lists_objects(client):
    r = client.get("/api/objects/station").json
    assert r["objects"] == [{"type": "station", "id": i, "name": n} for i, n in ontology.NAMES["station"].items()]
    assert client.get("/api/objects/spaceship").status_code == 404


def test_object_route_has_properties_links_both_ways_and_actions(client, fake):
    r = client.get("/api/objects/ingredient/pork?role=prep_cook").json
    assert r["name"] == "Pork"
    assert r["properties"] == [{"key": "inventory_pork_lbs", "value": fake["inventory_pork_lbs"]["value"],
                                "unit": fake["inventory_pork_lbs"]["unit"], "source": fake["inventory_pork_lbs"]["source"],
                                "kind": "assumed"}]
    assert [(x["link_name"], x["type"], x["id"]) for x in r["links_out"]] == [("priced_by", "price_series", "APU0000FD4101")]
    assert r["links_out"][0]["name"] == "Pork price"
    requires, supplies = r["links_in"][:2]
    assert (requires["link_name"], requires["type"], requires["id"]) == ("requires", "recipe", "house")
    assert requires["properties"]["grams"] == fake["pork_g"]["value"]
    assert (supplies["link_name"], supplies["type"], supplies["id"]) == ("supplies", "supplier", "ingredients")
    assert r["actions"] == [{"action": "order_supplies", "roles": ["kitchen_manager", "owner"], "allowed": False},
                            {"action": "change_recipe", "roles": ["kitchen_manager", "owner"], "allowed": False}]
    owner = client.get("/api/objects/ingredient/pork?role=owner").json["actions"]
    assert [a["allowed"] for a in owner] == [True, True]
    assert [a["allowed"] for a in client.get("/api/objects/ingredient/pork").json["actions"]] == [None, None]


def test_every_station_shows_its_links(client):
    def linked(i, side):
        return [(x["link_name"], x["type"], x["name"]) for x in client.get(f"/api/objects/station/{i}").json[side]]
    shop = ("has_station", "shop", "Your shop")
    staff = [("works_at", "role", r) for r in ("Owner", "Kitchen manager", "Prep cook")]
    assert linked("fold", "links_out") == [("feeds", "station", "Steam")]
    assert linked("fold", "links_in") == [shop, ("made_at", "recipe", "House dumpling"), *[
        ("runs_at", "step", s) for s in ("Make dough", "Prep filling", "Fold")], *staff,
        ("touches", "action", "Buy a folding machine")]
    assert linked("steam", "links_out") == [("feeds", "station", "Serve")]
    assert linked("steam", "links_in") == [shop, ("feeds", "station", "Fold"), ("runs_at", "step", "Steam"), *staff]
    assert linked("serve", "links_out") == []
    assert linked("serve", "links_in") == [shop, ("feeds", "station", "Steam"), ("runs_at", "step", "Serve"), *staff]


def test_every_station_shows_the_order_from_the_links_and_opens_without_one(client):
    get = lambda path: client.get(f"/api/objects/{path}").json  # noqa: E731
    fold, steam, serve = ({"type": "station", "id": i, "name": n} for i, n in (("fold", "Fold"), ("steam", "Steam"), ("serve", "Serve")))
    assert [get(f"station/{i}")["order"] for i in ("fold", "steam", "serve")] == [[fold, steam, serve]] * 3
    assert "order" not in get("ingredient/pork")

    def feeds(*links):
        conn = dbmod.get_db(write=True)
        with conn:
            conn.execute("DELETE FROM links WHERE link_name = 'feeds'")
            conn.executemany(ontology.INSERT_LINK, [("station", a, "feeds", "station", b, "{}") for a, b in links])
        conn.close()
    feeds(("serve", "steam"), ("steam", "fold"))
    assert get("station/fold")["order"] == [serve, steam, fold]
    feeds(("fold", "steam"))
    broken = get("station/fold")
    assert broken["ok"] and broken["name"] == "Fold" and "order" not in broken


def test_every_station_shows_its_own_numbers_with_a_source(client):
    for i, keys in {"fold": ["fold_rate_per_hr", "machine_rate_per_hr", "min_shift_hours", "max_shift_hours", "prep_cleanup_minutes_per_day"],
                    "steam": ["steamer_capacity", "steam_minutes", "steam_max_wait_minutes", "steamers", "steamer_price", "steamer_energy_per_day"], "serve": ["serve_minutes_per_order"]}.items():
        shown = {p["key"]: p for p in client.get(f"/api/objects/station/{i}").json["properties"]}
        assert all(shown[k]["source"] for k in keys)


def test_a_dumpling_shows_its_price_from_the_object_that_holds_it(client, fake):
    def shown(i):
        return {p["key"]: p["value"] for p in client.get(f"/api/objects/dumpling/{i}").json["properties"]}
    assert shown("frozen") == {k: fake[k]["value"] for k in ("buy_dumpling_g", "buy_case_price")}
    assert shown("house") == {"menu_price_per_dumpling": fake["menu_price_per_dumpling"]["value"]}
    conn = dbmod.get_db(write=True)
    with conn:
        conn.execute("UPDATE object_properties SET value = '77' WHERE key = 'menu_price_per_dumpling'")
    conn.close()
    assert shown("house") == {"menu_price_per_dumpling": 77}


def test_every_step_starts_from_what_an_earlier_one_made(client):
    have = set()
    for s in client.get("/api/objects/step").json["objects"]:
        step = client.get(f"/api/objects/step/{s['id']}").json
        ends = {name: {(x["type"], x["id"]) for x in step["links_out"] if x["link_name"] == name} for name in ("consumes", "produces")}
        assert ends["consumes"] <= have and ends["produces"] and step["properties"][0]["key"] == "description"
        have |= ends["produces"]
    assert have == {(t, i) for t in ("ingredient", "material", "dumpling") for i in ontology.NAMES[t]}
    grams = {i for (i,) in rows("SELECT to_id FROM links WHERE link_name = 'requires'")}
    mixed = {i for (i,) in rows("SELECT to_id FROM links WHERE link_name = 'consumes' AND to_type = 'ingredient'")}
    assert mixed == grams  # what the recipe asks for is what goes in


def test_a_step_is_timed_by_the_settings_of_its_station(client, fake):
    def shown(i):
        return {p["key"]: p["value"] for p in client.get(f"/api/objects/step/{i}").json["properties"]}
    assert shown("order")["time"] == "not modeled"
    for step, key in {"dough": "prep_cleanup_minutes_per_day", "filling": "prep_cleanup_minutes_per_day", "fold": "fold_rate_per_hr",
                      "steam": "steam_minutes", "serve": "serve_minutes_per_order"}.items():
        assert shown(step)[key] == fake[key]["value"]
    for i, p in rows("SELECT to_id, properties FROM links WHERE link_name = 'runs_at'"):
        assert {ontology.HOME[k] for k in json.loads(p)["settings"] if k in ontology.HOME} == {("station", i)}


def test_everyone_runs_every_step_but_a_prep_cook_does_not_order(client):
    who = {i: [x["id"] for x in client.get(f"/api/objects/step/{i}").json["links_in"] if x["link_name"] == "can_run"] for i in ontology.STEPS}
    everyone = ["owner", "kitchen_manager", "prep_cook"]
    assert who == {"order": everyone[:2], **dict.fromkeys(["dough", "filling", "fold", "steam", "serve"], everyone)}


def test_object_route_actions_fit_the_object(client):
    def acts(path):
        return [a["action"] for a in client.get(f"/api/objects/{path}").json["actions"]]
    assert acts("ingredient/other_filling") == ["change_recipe"]  # nothing on hand to order
    assert acts("recipe/house") == ["change_recipe"] and acts("rule/min_pork_share") == ["change_rule"]
    assert acts("station/fold") == ["buy_machine"] and acts("station/steam") == []
    assert acts("price_series/APUS49A74714") == ["respond_to_shock"] and acts("price_series/APU0000703112") == []
    assert acts("role/owner") == []
    can = client.get("/api/objects/role/prep_cook").json["links_out"]
    assert [(x["type"], x["id"], x["name"]) for x in can if x["link_name"] == "can_do"] == [("action", "propose_change", "Suggest a change to the owner")]


def test_object_route_errors(client):
    assert client.get("/api/objects/ingredient/gold").status_code == 404
    r = client.get("/api/objects/ingredient/pork?role=chef")
    assert r.status_code == 400 and "unknown role" in r.json["error"]


def test_every_action_is_an_object(client):
    assert {i for (i,) in rows("SELECT id FROM objects WHERE type = 'action'")} == set(actions.HANDLERS)
    r = client.get("/api/objects/action/change_recipe").json
    assert [p["key"] for p in r["properties"]] == ["description", "inputs", "rules"]
    assert all(p["value"] and p["kind"] == "rule" for p in r["properties"]) and "the pork rule" in r["properties"][2]["value"]
    assert [(x["link_name"], x["type"], x["id"]) for x in r["links_out"]] == [
        ("can_change", "type", "recipe"), ("can_change", "type", "ingredient")]
    assert [x["id"] for x in r["links_in"]] == ["kitchen_manager", "owner", "min_pork_share"]


def test_the_pork_rule_is_an_object_with_the_files_value_linked_to_the_action_it_limits(client, fake):
    r, a = client.get("/api/objects/rule/min_pork_share").json, fake["min_pork_share"]
    assert r["properties"] == [{"key": "min_pork_share", **{k: a[k] for k in ("value", "unit", "source", "kind")}}]
    assert a["unit"] == "share of all filling"
    assert [(x["link_name"], x["type"], x["id"]) for x in r["links_out"]] == [("applies_to", "action", "change_recipe")]
    assert "min_pork_share" not in [p["key"] for p in client.get("/api/objects/recipe/house").json["properties"]]  # one home
