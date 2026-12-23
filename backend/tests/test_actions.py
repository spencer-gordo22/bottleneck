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
from actions import ALLOWED, ROLES, ActionError, act, approve, reject, review, state  # noqa: E402
from errors import ApiError  # noqa: E402
from test_cost import CFG, PRICES, set_prices  # noqa: E402  made-up values and prices

# made-up shop values on top of the made-up cost config; 300/day is where make is cheaper
VALUES = {**CFG, "qty_per_day": 300, "min_pork_share": 0.5,
          "inventory_pork_lbs": 20, "inventory_flour_lbs": 20, "inventory_cabbage_lbs": 20}
VALID = {
    "buy_machine": {},
    "switch_mode": {"to": "buy"},
    "respond_to_shock": {"shocks": {"pork": 0.2}, "response": "absorb"},
    "change_recipe": {"pork_g": 12},  # 12 / 22 = 0.545 >= 0.5
    "order_supplies": {"ingredient": "pork", "lbs": 5},
    "propose_change": {"action": "buy_machine", "inputs": {}},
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
    return write


@pytest.fixture(autouse=True)
def shop(tmp_path, monkeypatch, assume):
    monkeypatch.setattr(dbmod, "DB_PATH", tmp_path / "t.db")
    dbmod.reset_sandbox().close()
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
    assert exp["cheaper"] == "make" and 200 < exp["break_even_qty"] < 300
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
    with pytest.raises(ActionError, match="below min_pork_share"):
        act("change_recipe", "kitchen_manager", "cheaper", {"pork_g": 5})  # 5 / 15 = 0.333
    act("change_recipe", "kitchen_manager", "exactly the minimum", {"pork_g": 10, "cabbage_g": 10})
    with pytest.raises(ActionError, match="below min_pork_share"):
        act("change_recipe", "owner", "more cabbage", {"cabbage_g": 11})  # checked against the current recipe
    assume({**VALUES, "min_pork_share": None})
    with pytest.raises(ActionError, match="min_pork_share"):
        act("change_recipe", "owner", "r", {"pork_g": 12})  # null rule: rejected, never guessed
    assert len(rows()) == 1


def test_state_is_replayed_from_the_log():
    act("order_supplies", "kitchen_manager", "restock", {"ingredient": "pork", "lbs": 5})
    act("order_supplies", "owner", "restock", {"ingredient": "pork", "lbs": 2.5})
    act("buy_machine", "owner", "folding is slow")
    act("switch_mode", "owner", "try buying", {"to": "buy"})
    assert current_state() == {"inventory_pork_lbs": 27.5, "labor_mode": "machine", "mode": "buy"}
    for action, inputs, match in [("buy_machine", {}, "already has a machine"),
                                  ("switch_mode", {"to": "buy"}, "already in buy"),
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
    with pytest.raises(ActionError, match="not a raise"):
        act("respond_to_shock", "owner", "r", {"shocks": shocks, "response": "raise_menu_price",
                                               "menu_price_per_dumpling": 1.5})
    with pytest.raises(ActionError, match="below min_pork_share"):
        act("respond_to_shock", "owner", "r", {"shocks": shocks, "response": "change_recipe", "pork_g": 1})
    act("respond_to_shock", "owner", "less pork", {"shocks": shocks, "response": "change_recipe", "pork_g": 11})
    act("respond_to_shock", "owner", "buy instead", {"shocks": shocks, "response": "switch_mode", "to": "buy"})
    assert current_state() == {"menu_price_per_dumpling": 1.5, "pork_g": 11, "mode": "buy"}
    with pytest.raises(ActionError, match="response"):
        act("respond_to_shock", "owner", "r", {"shocks": shocks, "response": "panic"})
    with pytest.raises(ApiError, match="unknown shock"):  # the scenario's own 400
        act("respond_to_shock", "owner", "r", {"shocks": {"beef": 1}, "response": "absorb"})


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
    with pytest.raises(ActionError) as e:
        approve(p["decision_id"], "owner", "again")
    assert e.value.status == 409


def test_proposal_reject_and_failed_approval():
    p = act("propose_change", "prep_cook", "buy a machine", {"action": "buy_machine"})
    bad = act("propose_change", "prep_cook", "way less pork", {"action": "change_recipe", "inputs": {"pork_g": 1}})
    with pytest.raises(ActionError, match="below min_pork_share"):
        approve(bad["decision_id"], "owner", "ok")  # approval runs the action's own checks
    out = reject(p["decision_id"], "owner", "too expensive")
    assert out["status"] == "rejected" and current_state() == {}
    conn = dbmod.get_db()
    assert [actions.proposal_status(conn, x["decision_id"]) for x in (p, bad)] == ["rejected", "proposed"]
    conn.close()
    with pytest.raises(ActionError) as e:
        reject(p["decision_id"], "owner", "again")
    assert e.value.status == 409
    with pytest.raises(ActionError) as e:
        reject(999, "owner", "r")
    assert e.value.status == 404
    with pytest.raises(ActionError, match="action must be one of"):
        act("propose_change", "prep_cook", "r", {"action": "propose_change"})


def test_log_is_append_only():
    act("buy_machine", "owner", "r")
    first = rows()
    with pytest.raises(ActionError):
        act("buy_machine", "owner", "again")  # a failed action appends nothing
    act("switch_mode", "owner", "r", {"to": "buy"})
    assert rows()[:1] == first and len(rows()) == 2  # earlier rows unchanged
    conn = dbmod.get_db(write=True)
    for sql in ("UPDATE decisions SET reason = 'edited'", "DELETE FROM decisions"):
        with pytest.raises(sqlite3.DatabaseError, match="append-only"):
            conn.execute(sql)
    conn.close()
    assert rows()[:1] == first


def test_review_expected_vs_actual_and_flip():
    d = act("buy_machine", "owner", "r")["decision_id"]
    r = review(d)
    assert r["make"]["difference"] == pytest.approx(0) and r["buy"]["difference"] == pytest.approx(0)
    assert (r["cheaper_then"], r["cheaper_now"], r["flipped"]) == ("make", "make", False)

    # pork jumps in the latest month: make pays it now, buy's lagged passthrough has not reached it yet
    set_prices({**PRICES, cost.PORK: {**PRICES[cost.PORK], "2025-12": 40}})
    r = review(d)
    machine = {**VALUES, "labor_mode": "machine"}
    assert r["make"]["expected"] == pytest.approx(r["make"]["actual"] - 10 * 36 / cost.GRAMS_PER_LB * 1.1)
    assert r["make"]["actual"] == pytest.approx(cost.make_cost(machine, 300)["per_dumpling"])
    assert r["buy"]["difference"] == pytest.approx(0)
    assert (r["cheaper_then"], r["cheaper_now"], r["flipped"]) == ("make", "buy", True)
    assert r["prices_then"][cost.PORK]["value"] == 4 and r["prices_now"][cost.PORK]["value"] == 40


def test_review_of_a_decision_saved_before_a_new_key(monkeypatch):
    d = act("buy_machine", "owner", "r")["decision_id"]
    monkeypatch.setattr(cost, "BUY_KEYS", cost.BUY_KEYS + ["added_later"])  # the model now needs a key its config lacks
    with pytest.raises(ActionError, match="saved before the model used added_later") as e:
        review(d)
    assert e.value.status == 400


def test_review_needs_an_expected_result(assume):
    assume({})
    d = act("buy_machine", "owner", "r")["decision_id"]
    with pytest.raises(ActionError, match="no expected result"):
        review(d)
    with pytest.raises(ActionError) as e:
        review(999)
    assert e.value.status == 404
