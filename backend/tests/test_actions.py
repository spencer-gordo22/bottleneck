import itertools
import json
import sqlite3
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import actions  # noqa: E402
import cost  # noqa: E402
import db as dbmod  # noqa: E402
import ontology  # noqa: E402
from actions import ROLES, ActionError, act, approve, reject, state  # noqa: E402
from errors import ApiError  # noqa: E402
from test_cost import CFG, set_prices  # noqa: E402  made-up values and prices

# who may do what, written out here so a change to the seed or the links can't slip through
ALLOWED = {
    "buy_machine": {"owner"},
    "switch_mode": {"owner"},
    "respond_to_shock": {"owner"},
    "change_recipe": {"owner", "kitchen_manager"},
    "change_rule": {"owner"},
    "order_supplies": {"owner", "kitchen_manager"},
    "propose_change": {"owner", "kitchen_manager", "prep_cook"},
}
# made-up shop values on top of the made-up cost config; 300/day is where make is cheaper
VALUES = {**CFG, "qty_per_day": 300, "min_pork_share": 0.3,
          "inventory_pork_lbs": 20, "inventory_flour_lbs": 20, "inventory_cabbage_lbs": 20}
VALID = {
    "buy_machine": {},
    "switch_mode": {"to": "make"},  # a new shop buys
    "respond_to_shock": {"shocks": {"pork": 0.2}, "response": "absorb"},
    "change_recipe": {"pork_g": 12},  # 12 / 32 = 0.375 >= 0.3
    "change_rule": {"min_pork_share": 0.2},
    "order_supplies": {"ingredient": "pork", "lbs": 5},
    "propose_change": {"action": "order_supplies", "inputs": {"ingredient": "flour", "lbs": 5}},  # fine after any of the others
}


@pytest.fixture
def assume(tmp_path, monkeypatch):
    """Write an assumptions file with these values, every other key null."""
    def write(values):
        a = json.loads(cost.ASSUMPTIONS_PATH.read_text())
        for k, v in a.items():
            v["value"] = values.get(k)
        p = tmp_path / f"assumptions-{len(list(tmp_path.glob('assumptions-*')))}.json"
        p.write_text(json.dumps(a))
        monkeypatch.setattr(cost, "ASSUMPTIONS_PATH", p)
        conn = dbmod.get_db(write=True)  # copy the new file into the objects, as a restart would
        with conn:
            ontology.seed(conn)
        conn.close()
    return write


@pytest.fixture(autouse=True)
def shop(assume):
    dbmod.build()
    set_prices()
    assume(VALUES)


def rows():
    conn = dbmod.get_db()
    try:
        return [dict(r) for r in conn.execute("SELECT * FROM decisions ORDER BY id")]
    finally:
        conn.close()


def current_state():
    conn = dbmod.get_db()
    try:
        return state(conn)
    finally:
        conn.close()


@pytest.mark.parametrize("action,role", list(itertools.product(ALLOWED, sorted(ROLES))))
def test_every_role_action_pair(action, role):
    if role in ALLOWED[action]:
        out = act(action, role, "a reason", VALID[action])
        assert out["status"] == ("proposed" if action == "propose_change" else "applied")
        assert [r["action"] for r in rows()] == [action]
    else:
        with pytest.raises(ActionError) as e:
            act(action, role, "a reason", VALID[action])
        assert e.value.status == 403 and rows() == []


def test_unknown_role_and_action():
    with pytest.raises(ActionError) as e:
        act("buy_machine", "ceo", "r")
    assert e.value.status == 403
    with pytest.raises(ActionError) as e:
        act("commit_make", "owner", "r")
    assert e.value.status == 404


def test_log_row_has_everything():
    act("respond_to_shock", "owner", "pork is up", VALID["respond_to_shock"])
    (r,) = rows()
    assert (r["action"], r["role"], r["reason"], r["status"], r["proposal_id"]) == (
        "respond_to_shock", "owner", "pork is up", "applied", None)
    assert r["at"] and json.loads(r["inputs_json"]) == VALID["respond_to_shock"]
    cfg = json.loads(r["config_json"])
    assert all(cfg[k] == v for k, v in VALUES.items())  # the full config, not just the inputs
    prices = json.loads(r["prices_json"])
    assert prices[cost.PORK] == {"date": "2025-12-01", "value": 4} and prices[cost.GAS]["date"] == "2025-12-08"
    exp = json.loads(r["expected_json"])
    assert exp["status"] == "computed" and exp["qty_per_day"] == 300
    assert exp["make_per_dumpling"] == pytest.approx(cost.make_cost(VALUES, 300)["per_dumpling"])
    assert exp["buy_per_dumpling"] == pytest.approx(cost.buy_cost(VALUES, 300)["per_dumpling"])
    assert exp["cheaper"] == "buy" and 300 < exp["break_even_qty"] < 400
    assert len(exp["scenario"]["weeks"]) == 16


def test_expected_lists_missing_values(assume):
    assume({})
    out = act("buy_machine", "owner", "r")
    assert out["expected"]["status"] == "not_computed" and "qty_per_day" in out["expected"]["missing"]


@pytest.mark.parametrize("reason", ["", "  ", None])
def test_reason_required(reason):
    with pytest.raises(ActionError, match="reason"):
        act("buy_machine", "owner", reason)
    assert rows() == []


def test_recipe_rejected_below_min_pork_share(assume):
    with pytest.raises(ActionError, match=r"that filling is \d+% pork, and you allow 30% at least"):
        act("change_recipe", "kitchen_manager", "cheaper", {"pork_g": 5})  # 5 / 25 = 0.2
    act("change_recipe", "kitchen_manager", "exactly the minimum", {"pork_g": 12, "cabbage_g": 18})
    with pytest.raises(ActionError, match=r"that filling is \d+% pork, and you allow 30% at least"):
        act("change_recipe", "owner", "more cabbage", {"cabbage_g": 19})  # checked against the current recipe
    assume({**VALUES, "min_pork_share": None})
    with pytest.raises(ActionError, match="min_pork_share"):
        act("change_recipe", "owner", "r", {"pork_g": 13})  # null rule: rejected, never guessed
    assume({**VALUES, "other_filling_g": None})
    with pytest.raises(ActionError, match="other_filling_g"):
        act("change_recipe", "owner", "r", {"pork_g": 13})
    assert len(rows()) == 1


def test_the_pork_rule_is_the_value_on_its_object_not_the_files(assume):
    def least(value):
        link(f"UPDATE object_properties SET value = '{value}' WHERE object_type = 'rule' AND object_id = 'min_pork_share'")
    more = {"pork_g": 12}  # 12 / 32 = 37%, fine by the file's 30%
    assert prop("rule", "min_pork_share", "min_pork_share")[0] == "0.3"
    least(0.4)
    with pytest.raises(ActionError, match="that filling is 37% pork, and you allow 40% at least"):
        act("change_recipe", "owner", "r", more)
    least(0.2)
    assert act("change_recipe", "owner", "r", {"pork_g": 5})["status"] == "applied"  # 5 / 25 = 20%, under the file's
    assume({**VALUES, "min_pork_share": 0.25})
    assert prop("rule", "min_pork_share", "min_pork_share")[0] == "0.25"  # a new shop starts from the file


def test_the_owner_changing_the_pork_rule_changes_which_recipes_pass():
    low = {"pork_g": 5}  # 5 / 25 = 20%
    with pytest.raises(ActionError, match="that filling is 20% pork, and you allow 30% at least"):
        act("change_recipe", "owner", "r", low)
    out = act("change_rule", "owner", "pork is dear", {"min_pork_share": 0.2})
    assert act("change_recipe", "kitchen_manager", "r", low)["status"] == "applied"  # the same recipe
    act("change_rule", "owner", "it got bland", {"min_pork_share": 0.4})  # above the recipe there is now, which stays
    assert objects(ontology.config)["pork_g"] == 5
    with pytest.raises(ActionError, match="that filling is 37% pork, and you allow 40% at least"):
        act("change_recipe", "owner", "r", {"pork_g": 12})  # 12 / 32, fine by the first rule
    assert prop("rule", "min_pork_share", "min_pork_share") == ("0.4", "decision #3", "decided")

    first = rows()[0]
    assert [first[k] for k in ("action", "role", "reason", "status")] == ["change_rule", "owner", "pork is dear", "applied"]
    assert json.loads(first["inputs_json"]) == json.loads(first["changes_json"]) == {"min_pork_share": 0.2}
    assert json.loads(first["config_json"])["min_pork_share"] == 0.2 and changed(1) == {("rule", "min_pork_share"): ["min_pork_share"]}
    assert out["changed"] == [{"type": "rule", "id": "min_pork_share", "name": "Pork rule", "values": [{"key": "min_pork_share", "old": 0.3, "new": 0.2}]}]


@pytest.mark.parametrize("role", ["prep_cook", "kitchen_manager"])
def test_only_the_owner_changes_the_pork_rule_and_the_others_can_suggest_it(role):
    with pytest.raises(ActionError, match="may not do this; needs owner") as e:
        act("change_rule", role, "r", {"min_pork_share": 0.2})
    assert e.value.status == 403 and rows() == [] and objects(ontology.config)["min_pork_share"] == 0.3
    p = act("propose_change", role, "r", {"action": "change_rule", "inputs": {"min_pork_share": 0.2}})["decision_id"]
    assert objects(ontology.config)["min_pork_share"] == 0.3
    approve(p, "owner", "r")
    assert objects(ontology.config)["min_pork_share"] == 0.2


def test_more_seasoning_is_no_way_around_the_pork_rule():
    low = {"other_filling_g": 20}  # 10 / 20 of the pork and cabbage as before, but 10 / 40 = 25% of all the filling
    shocked = {"shocks": {"pork": 0.2}, "response": "change_recipe", **low}
    for action, inputs in [("change_recipe", low), ("respond_to_shock", shocked), ("propose_change", {"action": "change_recipe", "inputs": low}),
                           ("propose_change", {"action": "respond_to_shock", "inputs": shocked})]:
        with pytest.raises(ActionError, match="that filling is 25% pork, and you allow 30% at least"):
            act(action, "owner", "r", inputs)
    assert rows() == []
    p = act("propose_change", "prep_cook", "r", {"action": "change_recipe", "inputs": {"other_filling_g": 13}})  # 10 / 33 = 0.303
    act("change_recipe", "owner", "r", {"cabbage_g": 13})
    with pytest.raises(ActionError, match="that filling is 27% pork, and you allow 30% at least"):  # 10 / 36 with both
        approve(p["decision_id"], "owner", "r")
    assert current_state() == {"cabbage_g": 13}


def test_state_is_replayed_from_the_log():
    act("order_supplies", "kitchen_manager", "restock", {"ingredient": "pork", "lbs": 5})
    act("order_supplies", "owner", "restock", {"ingredient": "pork", "lbs": 2.5})
    act("buy_machine", "owner", "folding is slow")
    act("switch_mode", "owner", "try making", {"to": "make"})
    assert current_state() == {"inventory_pork_lbs": 27.5, "labor_mode": "machine", "mode": "make"}
    for action, inputs, match in [("buy_machine", {}, "already has a machine"),
                                  ("switch_mode", {"to": "make"}, "already makes its own"),
                                  ("switch_mode", {"to": "both"}, "make or buy"),
                                  ("order_supplies", {"ingredient": "beef", "lbs": 1}, "ingredient"),
                                  ("order_supplies", {"ingredient": "pork", "lbs": 0}, "lbs")]:
        with pytest.raises(ActionError, match=match):
            act(action, "owner", "r", inputs)
    assert json.loads(rows()[-1]["expected_json"])["make_per_dumpling"] == pytest.approx(
        cost.make_cost({**VALUES, "labor_mode": "machine"}, 300)["per_dumpling"])


def test_order_supplies_refuses_unknown_inventory(assume):
    assume({**VALUES, "inventory_flour_lbs": None})
    with pytest.raises(ActionError, match="inventory_flour_lbs is unknown"):
        act("order_supplies", "owner", "r", {"ingredient": "flour", "lbs": 5})


def test_shock_responses():
    shocks = {"pork": 0.2}
    act("respond_to_shock", "owner", "wait it out", {"shocks": shocks, "response": "absorb"})
    act("respond_to_shock", "owner", "pass it on", {"shocks": shocks, "response": "raise_menu_price",
                                                     "menu_price_per_dumpling": 1.5})
    with pytest.raises(ActionError, match=r"above today's \$1\.50"):
        act("respond_to_shock", "owner", "r", {"shocks": shocks, "response": "raise_menu_price",
                                               "menu_price_per_dumpling": 1.5})
    with pytest.raises(ActionError, match=r"that filling is \d+% pork, and you allow 30% at least"):
        act("respond_to_shock", "owner", "r", {"shocks": shocks, "response": "change_recipe", "pork_g": 1})
    act("respond_to_shock", "owner", "less pork", {"shocks": shocks, "response": "change_recipe", "pork_g": 11})
    act("respond_to_shock", "owner", "make instead", {"shocks": shocks, "response": "switch_mode", "to": "make"})
    assert current_state() == {"menu_price_per_dumpling": 1.5, "pork_g": 11, "mode": "make"}
    with pytest.raises(ActionError, match="response"):
        act("respond_to_shock", "owner", "r", {"shocks": shocks, "response": "panic"})
    with pytest.raises(ApiError, match="unknown shock"):  # the scenario's own 400
        act("respond_to_shock", "owner", "r", {"shocks": {"beef": 1}, "response": "absorb"})


def test_a_full_log_takes_no_more_decisions(monkeypatch):
    monkeypatch.setattr(actions, "MOST", 1)
    act("propose_change", "prep_cook", "made up", {"action": "buy_machine"})
    for more in (lambda: act("buy_machine", "owner", "made up"), lambda: approve(1, "owner", "made up"), lambda: reject(1, "owner", "made up")):
        with pytest.raises(ActionError, match="log is full at 1 decisions: press Start over") as e:
            more()
        assert e.value.status == 409
    db = dbmod.get_db()
    assert db.execute("SELECT count(*) FROM decisions").fetchone()[0] == 1 and state(db) == {}
    db.close()


def test_proposal_approve():
    p = act("propose_change", "prep_cook", "less pork tastes fine", {"action": "change_recipe", "inputs": {"pork_g": 11}})
    assert current_state() == {}  # a proposal changes nothing
    with pytest.raises(ActionError) as e:
        approve(p["decision_id"], "kitchen_manager", "ok")
    assert e.value.status == 403
    out = approve(p["decision_id"], "owner", "tried it, agreed")
    assert out["status"] == "applied" and current_state() == {"pork_g": 11}
    applied = rows()[-1]
    assert (applied["action"], applied["proposal_id"], applied["role"]) == ("change_recipe", p["decision_id"], "owner")
    conn = dbmod.get_db()
    assert actions.proposal_status(conn, p["decision_id"]) == "approved"
    conn.close()
    with pytest.raises(ActionError, match="suggestion #1 was already approved") as e:
        approve(p["decision_id"], "owner", "again")
    assert e.value.status == 409


@pytest.mark.parametrize("action,inputs,moves", [
    ("buy_machine", {}, True),
    ("buy_machine", {"also_make": True}, True),
    ("switch_mode", {"to": "make"}, False),  # each way costs the same whichever the shop uses
    ("change_recipe", {"pork_g": 11}, True),
    ("change_rule", {"min_pork_share": 0.5}, False),
    ("order_supplies", {"ingredient": "pork", "lbs": 5}, False),
    ("respond_to_shock", {"shocks": {"pork": 0.2}, "response": "raise_menu_price", "menu_price_per_dumpling": 2}, False),
    ("respond_to_shock", {"shocks": {"pork": 0.2}, "response": "change_recipe", "pork_g": 11}, True),
])
def test_a_suggestion_saves_the_forecast_of_the_owners_own_action(action, inputs, moves):
    own = act(action, "owner", "r", inputs)["expected"]
    dbmod.build()  # a new shop, as it was before that
    set_prices()
    before = objects(ontology.config)
    today = actions.expected(before)
    p = act("propose_change", "prep_cook", "r", {"action": action, "inputs": inputs})
    (row,) = rows()
    forecast = json.loads(row["expected_json"])
    assert forecast == p["expected"] == own and (forecast["make_per_dumpling"] != today["make_per_dumpling"]) == moves
    assert ("scenario" in forecast) == (action == "respond_to_shock")
    # and nothing else is different until the owner approves
    assert json.loads(row["changes_json"]) == p["changes"] == current_state() == {}
    assert json.loads(row["config_json"]) == objects(ontology.config) == before and actions.expected(before) == today
    assert approve(p["decision_id"], "owner", "r")["expected"] == json.loads(rows()[-1]["expected_json"]) == forecast


def test_proposal_reject_and_failed_approval():
    p = act("propose_change", "prep_cook", "buy a machine", {"action": "buy_machine"})
    act("change_recipe", "owner", "more pork", {"pork_g": 12})
    bad = act("propose_change", "prep_cook", "more cabbage too", {"action": "change_recipe", "inputs": {"cabbage_g": 18}})
    act("change_recipe", "owner", "a bit less pork", {"pork_g": 11})  # 11 / 39 = 0.28 with the suggested cabbage
    with pytest.raises(ActionError, match=r"that filling is \d+% pork, and you allow 30% at least"):
        approve(bad["decision_id"], "owner", "ok")  # approval runs the action's own checks
    out = reject(p["decision_id"], "owner", "too expensive")
    assert out["status"] == "rejected" and current_state() == {"pork_g": 11}
    conn = dbmod.get_db()
    assert [actions.proposal_status(conn, x["decision_id"]) for x in (p, bad)] == ["rejected", "proposed"]
    conn.close()
    with pytest.raises(ActionError, match="suggestion #1 was already turned down") as e:
        reject(p["decision_id"], "owner", "again")
    assert e.value.status == 409
    with pytest.raises(ActionError) as e:
        reject(999, "owner", "r")
    assert e.value.status == 404
    with pytest.raises(ActionError, match="action must be one of"):
        act("propose_change", "prep_cook", "r", {"action": "propose_change"})


def test_a_save_sent_again_with_its_id_is_logged_once():
    from app import app
    c = app.test_client()

    def send(path, request_id, role="owner", **body):
        r = c.post(f"/api/{path}", json={"role": role, "reason": "r", "request_id": request_id, **body})
        return r.status_code, r.json
    suggestion = {"role": "prep_cook", "inputs": {"action": "order_supplies", "inputs": {"ingredient": "pork", "lbs": 5}}}
    order = {"inputs": {"ingredient": "pork", "lbs": 5}}  # each of these would go through twice
    for n, (path, body) in enumerate([("actions/order_supplies", order), ("actions/propose_change", suggestion), ("actions/propose_change", suggestion),
                                      ("proposals/2/approve", {}), ("proposals/3/reject", {})], 1):
        first = send(path, f"id-{n}", **body)
        assert first[0] == 200 and first[1]["decision_id"] == n
        assert send(path, f"id-{n}", **body) == first and len(rows()) == n
    assert current_state() == {"inventory_pork_lbs": 30}  # 20 + 5 + 5
    assert send("actions/order_supplies", "id-6", **order)[1]["decision_id"] == 6  # another id is another order


@pytest.mark.parametrize("again", [
    lambda: act("order_supplies", "owner", "r", {"ingredient": "pork", "lbs": 50}, "one"),
    lambda: act("order_supplies", "owner", "another reason", {"ingredient": "pork", "lbs": 5}, "one"),
    lambda: act("buy_machine", "owner", "r", None, "one"),
    lambda: act("order_supplies", "prep_cook", "r", {"ingredient": "pork", "lbs": 5}, "one"),
    lambda: approve(1, "owner", "r", "one"),
])
def test_something_else_under_a_saved_id_is_refused_and_says_what_was_saved(again):
    act("order_supplies", "owner", "r", {"ingredient": "pork", "lbs": 5}, "one")
    with pytest.raises(ActionError, match="your first try did go through, as decision #1: to change more, cancel and open the form again") as e:
        again()
    assert e.value.status == 409 and len(rows()) == 1 and current_state() == {"inventory_pork_lbs": 25}  # 20 + 5


def test_a_refused_save_keeps_nothing_under_its_id():
    with pytest.raises(ActionError, match="already buys frozen"):
        act("switch_mode", "owner", "r", {"to": "buy"}, "one")
    assert act("switch_mode", "owner", "r", {"to": "make"}, "one")["changes"] == {"mode": "make"}
    assert len(rows()) == 1


@pytest.mark.parametrize("action,inputs,says", [
    ("change_recipe", {}, "nothing changed: give at least one new amount"),
    ("change_recipe", {"pork_g": 10}, "already has those amounts"),
    ("change_recipe", {"pork_g": 5}, "that filling is 20% pork, and you allow 30% at least"),
    ("change_recipe", {"pork_g": 8.55}, "that filling is 29% pork, and you allow 30% at least"),  # 29.9% doesn't read as enough
    ("change_recipe", {"pork_g": 0, "cabbage_g": 0, "other_filling_g": 0}, "a dumpling needs some filling"),
    ("change_rule", {"min_pork_share": 0.3}, "you allow 30% pork at least already"),
    *[("change_rule", {"min_pork_share": x}, "min_pork_share must be a number from 0 to 1$") for x in (1.01, -0.01, float("nan"), True, "0.4", None)],
    ("change_rule", {}, "min_pork_share must be a number from 0 to 1$"),
    ("switch_mode", {"to": "buy"}, "already buys frozen"),
    ("switch_mode", {}, "to must be make or buy"),
    ("buy_machine", {}, "already has a machine"),
    ("order_supplies", {"ingredient": "pork", "lbs": 0}, "lbs must be a number above 0, up to 1,000,000,000"),
    ("respond_to_shock", {"shocks": {"beef": 1}, "response": "absorb"}, "unknown shock beef"),
    ("respond_to_shock", {"shocks": {"pork": 0, "flour": 0}, "response": "absorb"}, "nothing to respond to: change a price at the top first"),
    ("respond_to_shock", {"shocks": {"pork": 0.2}, "response": "change_recipe", "pork_g": 5}, "that filling is 20% pork, and you allow 30% at least"),
])
def test_a_suggestion_is_refused_like_the_action_itself(action, inputs, says):
    act("buy_machine", "owner", "r")
    before = rows()
    with pytest.raises(ApiError, match=says):
        act(action, "owner", "r", inputs)
    with pytest.raises(ApiError, match=says):
        act("propose_change", "prep_cook", "r", {"action": action, "inputs": inputs})
    assert rows() == before


def test_log_is_append_only():
    act("buy_machine", "owner", "r")
    first = rows()
    with pytest.raises(ActionError):
        act("buy_machine", "owner", "again")  # a failed action appends nothing
    act("switch_mode", "owner", "r", {"to": "make"})
    assert rows()[:1] == first and len(rows()) == 2  # earlier rows unchanged
    conn = dbmod.get_db(write=True)
    for sql in ("UPDATE decisions SET reason = 'edited'", "DELETE FROM decisions"):
        with pytest.raises(sqlite3.DatabaseError, match="append-only"):
            conn.execute(sql)
    conn.close()
    assert rows()[:1] == first


def objects(fn):
    conn = dbmod.get_db()
    try:
        return fn(conn)
    finally:
        conn.close()


def changed(decision_id):
    return objects(lambda db: {(t, i): json.loads(p)["keys"] for t, i, p in db.execute(
        "SELECT to_type, to_id, properties FROM links WHERE from_type = 'decision' AND from_id = ? AND link_name = 'changed'",
        (str(decision_id),))})


def prop(t, i, k):
    return objects(lambda db: tuple(db.execute("SELECT value, source, kind FROM object_properties "
                                               "WHERE object_type = ? AND object_id = ? AND key = ?", (t, i, k)).fetchone()))


def test_change_recipe_writes_the_grams_on_the_requires_link():
    d = act("change_recipe", "kitchen_manager", "more pork", {"pork_g": 12})["decision_id"]
    link = objects(lambda db: json.loads(db.execute("SELECT properties FROM links WHERE link_name = 'requires' "
                                                    "AND to_id = 'pork'").fetchone()[0]))
    assert (link["grams"], link["source"], link["kind"]) == (12, f"decision #{d}", "decided")
    assert changed(d) == {("recipe", "house"): ["pork_g"], ("ingredient", "pork"): ["pork_g"]}
    assert objects(lambda db: db.execute("SELECT name FROM objects WHERE type = 'decision' AND id = ?",
                                         (str(d),)).fetchone()[0]) == f"#{d} change recipe"


def test_order_supplies_adds_to_what_is_on_hand():
    d = act("order_supplies", "owner", "restock", {"ingredient": "flour", "lbs": 5})["decision_id"]
    assert prop("ingredient", "flour", "inventory_flour_lbs") == ("25", f"decision #{d}", "decided")  # 20 + 5
    assert changed(d) == {("ingredient", "flour"): ["inventory_flour_lbs"]}


def test_buy_machine_makes_a_machine_at_the_fold_station():
    d = act("buy_machine", "owner", "faster folding")["decision_id"]
    assert objects(lambda db: [tuple(r) for r in db.execute("SELECT to_type, to_id FROM links WHERE from_type = 'machine' "
                                                            "AND link_name = 'installed_at'")]) == [("station", "fold")]
    assert changed(d) == {("machine", "fold_machine"): ["labor_mode"], ("station", "fold"): ["labor_mode"]}


BOTH = {"labor_mode": "machine", "mode": "make"}


def test_buying_a_machine_can_also_switch_to_making_as_one_decision():
    out = act("buy_machine", "owner", "fold our own", {"also_make": True})
    (r,) = rows()
    assert (r["action"], json.loads(r["inputs_json"])) == ("buy_machine", {"also_make": True})
    assert json.loads(r["changes_json"]) == out["changes"] == current_state() == BOTH
    assert BOTH.items() <= json.loads(r["config_json"]).items() and BOTH.items() <= objects(ontology.config).items()
    assert changed(out["decision_id"]) == {("machine", "fold_machine"): ["labor_mode"], ("station", "fold"): ["labor_mode"],
                                           ("supplier", "frozen"): ["mode"], ("supplier", "ingredients"): ["mode"]}


@pytest.mark.parametrize("inputs", [{}, {"also_make": False}, {"also_make": None}])
def test_a_machine_alone_leaves_the_shop_buying(inputs):
    assert act("buy_machine", "owner", "r", inputs)["changes"] == {"labor_mode": "machine"}
    assert objects(ontology.config)["mode"] == "buy"


@pytest.mark.parametrize("role", ["prep_cook", "kitchen_manager"])
def test_also_switching_is_still_only_for_who_can_buy_the_machine(role):
    before = objects(ontology.config)
    with pytest.raises(ActionError) as e:
        act("buy_machine", role, "r", {"also_make": True})
    assert e.value.status == 403 and rows() == [] and objects(ontology.config) == before


def test_a_shop_that_makes_its_own_already_just_gets_the_machine():
    act("switch_mode", "owner", "r", {"to": "make"})
    act("propose_change", "prep_cook", "r", {"action": "buy_machine", "inputs": {"also_make": True}})  # not refused either
    out = act("buy_machine", "owner", "r", {"also_make": True})
    assert out["changes"] == {"labor_mode": "machine"} and len(rows()) == 3 and current_state() == BOTH
    assert set(changed(out["decision_id"])) == {("machine", "fold_machine"), ("station", "fold")}  # no supplier


@pytest.mark.parametrize("switched,changes", [(False, BOTH), (True, {"labor_mode": "machine"})])
def test_a_suggested_machine_and_switch_is_one_decision_once_approved(switched, changes):
    from app import app
    c = app.test_client()
    p = c.post("/api/actions/propose_change", json={"role": "prep_cook", "reason": "r", "inputs": {
        "action": "buy_machine", "inputs": {"also_make": True}}}).json["decision_id"]
    assert current_state() == {}
    if switched:  # the owner made the switch before answering: only the machine is left to buy
        act("switch_mode", "owner", "r", {"to": "make"})
    before = rows()
    r = c.post(f"/api/proposals/{p}/approve", json={"role": "owner", "reason": "ok"})
    assert r.status_code == 200 and r.json["changes"] == changes
    assert rows()[:-1] == before and rows()[-1]["proposal_id"] == p
    assert BOTH.items() <= objects(ontology.config).items()


def test_switch_mode_marks_the_active_supplier():
    start = "how the shop starts, before any decision"
    assert prop("supplier", "frozen", "active") == ("true", start, "my choice")  # a new shop buys
    assert prop("supplier", "ingredients", "active") == ("false", start, "my choice")
    d1 = act("switch_mode", "owner", "make", {"to": "make"})["decision_id"]
    assert prop("supplier", "frozen", "active") == ("false", f"decision #{d1}", "decided")
    assert prop("supplier", "ingredients", "active") == ("true", f"decision #{d1}", "decided")
    assert changed(d1) == {("supplier", "frozen"): ["mode"], ("supplier", "ingredients"): ["mode"]}


def test_respond_to_shock_links_the_shocked_series():
    d = act("respond_to_shock", "owner", "pork up", {"shocks": {"pork": 0.2, "gas": 0.1, "flour": 0, "seasoning": 0.3, "rent_energy": 0.4},
                                                      "response": "raise_menu_price", "menu_price_per_dumpling": 2})["decision_id"]
    got = objects(lambda db: dict(db.execute("SELECT to_id, properties FROM links WHERE from_id = ? "
                                             "AND link_name = 'responds_to'", (str(d),)).fetchall()))
    assert {k: json.loads(v) for k, v in got.items()} == {cost.PORK: {"shock": 0.2}, cost.GAS: {"shock": 0.1}}
    assert prop("shop", "shop", "menu_price_per_dumpling")[0] == "2"
    assert changed(d) == {("shop", "shop"): ["menu_price_per_dumpling"]}


def test_an_action_returns_each_object_it_changed_old_and_new():
    def got(r):
        return [(o["type"], o["id"], [(v["key"], v["old"], v["new"]) for v in o["values"]]) for o in r["changed"]]
    assert got(act("change_recipe", "owner", "r", {"pork_g": 12, "wrapper_g": 11})) == [
        ("recipe", "house", [("pork_g", 10, 12), ("wrapper_g", 10, 11)]),
        ("ingredient", "pork", [("pork_g", 10, 12)]), ("ingredient", "flour", [("wrapper_g", 10, 11)])]
    act("order_supplies", "owner", "r", {"ingredient": "pork", "lbs": 5})
    r = act("order_supplies", "owner", "r", {"ingredient": "pork", "lbs": 5})  # old is what the last decision left
    assert got(r) == [("ingredient", "pork", [("inventory_pork_lbs", 25, 30)])] and r["changed"][0]["name"] == "Pork"
    assert got(act("switch_mode", "owner", "r", {"to": "make"})) == [
        ("supplier", "frozen", [("mode", "buy", "make")]), ("supplier", "ingredients", [("mode", "buy", "make")])]
    p = act("propose_change", "prep_cook", "r", {"action": "buy_machine"})
    assert p["changed"] == []
    assert got(approve(p["decision_id"], "owner", "r")) == [
        ("machine", "fold_machine", [("labor_mode", None, "machine")]), ("station", "fold", [("labor_mode", None, "machine")])]
    p = act("propose_change", "prep_cook", "r", {"action": "switch_mode", "inputs": {"to": "buy"}})
    assert reject(p["decision_id"], "owner", "r")["changed"] == []


def test_proposals_and_rejections_are_decision_objects_that_change_nothing():
    p = act("propose_change", "prep_cook", "a machine?", {"action": "buy_machine"})["decision_id"]
    r = reject(p, "owner", "not yet")["decision_id"]
    ids = objects(lambda db: [i for (i,) in db.execute("SELECT id FROM objects WHERE type = 'decision' ORDER BY rowid")])
    assert ids == [str(p), str(r)] and changed(p) == changed(r) == {}


def test_a_failed_action_writes_no_objects():
    before = objects(lambda db: db.execute("SELECT COUNT(*) FROM objects").fetchone()[0])
    with pytest.raises(ActionError):
        act("change_recipe", "owner", "too little pork", {"pork_g": 1})
    assert objects(lambda db: db.execute("SELECT COUNT(*) FROM objects").fetchone()[0]) == before


def test_objects_hold_what_the_log_replays_to():
    for action, inputs in VALID.items():
        act(action, "owner", "every action", inputs)
    act("switch_mode", "owner", "back", {"to": "buy"})
    act("respond_to_shock", "owner", "less pork", {"shocks": {"pork": 0.1}, "response": "change_recipe", "cabbage_g": 9})
    replayed = current_state()
    now = objects(ontology.config)
    assert {k: now[k] for k in replayed} == replayed
    # what no decision touched is still the file's value (keys VALUES leaves out are null in the file)
    assert {k: v for k, v in now.items() if k not in replayed} == {k: VALUES.get(k) for k in now if k not in replayed}


def test_object_route_lists_the_decisions_that_touched_it():
    from app import app
    c = app.test_client()
    d1 = act("order_supplies", "owner", "restock", {"ingredient": "pork", "lbs": 5})["decision_id"]
    act("order_supplies", "owner", "flour too", {"ingredient": "flour", "lbs": 5})
    d3 = act("respond_to_shock", "owner", "pork up", {"shocks": {"pork": 0.2}, "response": "absorb"})["decision_id"]
    d4 = act("change_recipe", "owner", "more pork", {"pork_g": 12})["decision_id"]
    h = c.get("/api/objects/ingredient/pork").json["history"]
    assert [(x["id"], x["action"], x["link_name"], x["properties"]) for x in h] == [
        (d4, "change_recipe", "changed", {"keys": ["pork_g"]}), (d1, "order_supplies", "changed", {"keys": ["inventory_pork_lbs"]})]
    assert h[0]["reason"] == "more pork" and h[0]["role"] == "owner"
    assert [(x["id"], x["link_name"]) for x in c.get(f"/api/objects/price_series/{cost.PORK}").json["history"]] == [
        (d3, "responds_to")]
    assert c.get("/api/objects/shop/shop").json["history"] == []


def test_recipe_amounts_left_as_they_were_keep_their_source():
    same = {k: VALUES[k] for k in actions.RECIPE}
    r = act("change_recipe", "owner", "more pork", {**same, "pork_g": 12})
    assert r["changes"] == {"pork_g": 12}
    assert changed(r["decision_id"]) == {("recipe", "house"): ["pork_g"], ("ingredient", "pork"): ["pork_g"]}
    kinds = objects(lambda db: {i: json.loads(p)["kind"] for i, p in db.execute(
        "SELECT to_id, properties FROM links WHERE link_name = 'requires'")})
    assert [i for i, k in kinds.items() if k == "decided"] == ["pork"]
    with pytest.raises(ActionError, match="already has those amounts"):
        act("change_recipe", "owner", "no change", {"pork_g": 12})


def test_a_failed_object_write_undoes_the_log_row(monkeypatch):
    def boom(*args):
        raise RuntimeError("boom")
    monkeypatch.setattr(ontology, "record", boom)
    with pytest.raises(RuntimeError):
        act("switch_mode", "owner", "r", {"to": "make"})
    assert rows() == []


def test_decided_grams_are_stored_exactly():
    act("change_recipe", "owner", "r", {"pork_g": 500 / 41})
    assert objects(ontology.config)["pork_g"] == current_state()["pork_g"] == 500 / 41


@pytest.mark.parametrize("grams", [float("nan"), float("inf")])
def test_amounts_must_be_real_numbers(grams):
    with pytest.raises(ActionError, match="must be a number"):
        act("change_recipe", "owner", "r", {"other_filling_g": grams})
    assert rows() == []


def test_actions_change_exactly_the_object_types_and_stations_they_link_to():
    runs = [*{**VALID, "buy_machine": {"also_make": True}, "switch_mode": {"to": "buy"}}.items()] + [
        ("respond_to_shock", {"shocks": {"pork": 0.1}, "response": r, **extra}) for r, extra in [
            ("raise_menu_price", {"menu_price_per_dumpling": 3}), ("change_recipe", {"cabbage_g": 9}), ("switch_mode", {"to": "make"})]]
    did = {a: set() for a in actions.HANDLERS}
    for action, inputs in runs:
        did[action] |= {x for t, i in changed(act(action, "owner", "r", inputs)["decision_id"]) for x in (t, i if t == "station" else t)}
    linked = {a: set() for a in actions.HANDLERS}
    for a, t in objects(lambda db: db.execute("SELECT from_id, to_id FROM links WHERE link_name IN ('can_change', 'touches')").fetchall()):
        linked[a].add(t)
    assert did == linked


def link(sql):
    conn = dbmod.get_db(write=True)
    with conn:
        conn.execute(sql)
    conn.close()


@pytest.mark.parametrize("answer", [approve, reject])
def test_only_the_owner_answers_a_proposal_and_that_comes_from_the_links(answer):
    ask = lambda **i: act("propose_change", "prep_cook", "r", i)["decision_id"]  # noqa: E731
    recipe, machine = ask(action="change_recipe", inputs={"pork_g": 11}), ask(action="buy_machine")

    def refused(role, says):
        with pytest.raises(ActionError, match=says) as e:
            answer(machine, role, "r")
        assert e.value.status == 403 and len(rows()) == 2 and current_state() == {}
    refused("kitchen_manager", "may not do this; needs owner")
    refused("prep_cook", "may not do this; needs owner")

    link("DELETE FROM links WHERE link_name = 'can_approve'")  # no link, no permission
    refused("owner", "may not do this")
    link("INSERT INTO links VALUES ('role', 'kitchen_manager', 'can_approve', 'action', 'propose_change', '{}')")
    refused("owner", "needs kitchen_manager")
    if answer is approve:
        refused("kitchen_manager", "needs owner")  # approving a machine is buying one, which this role can't do
    assert answer(recipe, "kitchen_manager", "r")["status"] == ("applied" if answer is approve else "rejected")


def test_permissions_match_what_they_were_and_come_from_the_links():
    assert set(ALLOWED) == set(actions.HANDLERS)
    assert objects(lambda db: {a: ontology.allowed(db, a) for a in ALLOWED}) == ALLOWED
    link("DELETE FROM links WHERE link_name = 'can_do' AND to_id = 'order_supplies' AND from_id = 'kitchen_manager'")
    with pytest.raises(ActionError, match="may not do this") as e:
        act("order_supplies", "kitchen_manager", "r", VALID["order_supplies"])
    assert e.value.status == 403 and rows() == []
    link("DELETE FROM links WHERE link_name = 'can_do'")  # no links: nobody may do anything
    for action in ALLOWED:
        with pytest.raises(ActionError, match="may not do this"):
            act(action, "owner", "r", VALID[action])
    link("INSERT INTO links VALUES ('role', 'prep_cook', 'can_do', 'action', 'buy_machine', '{}')")
    assert act("buy_machine", "prep_cook", "r")["status"] == "applied"  # the link is what decides


def test_an_order_too_big_for_the_models_is_refused(assume):
    assume({"inventory_pork_lbs": 5})
    for lbs in (cost.MAX * 1000, cost.MAX):  # too big on its own, and with the 5 on hand
        with pytest.raises(ActionError, match="must be a number (above 0, up|from 0) to 1,000,000,000"):
            act("order_supplies", "owner", "too much", {"ingredient": "pork", "lbs": lbs})
