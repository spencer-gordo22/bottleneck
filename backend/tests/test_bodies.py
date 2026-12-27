"""What a POST body may hold (bodies.py). Every refusal is a 400 with a plain reason."""
import json

import pytest

import actions
import bodies
import cost
from app import app
from test_actions import VALID, assume, shop  # noqa: F401  made-up values; shop = autouse db + prices + assumptions
from test_app import err


def refused(path, body):
    return err(app.test_client().post(path, json=body), 400)


@pytest.mark.parametrize("path,body,says", [
    ("cost/sweep", {"quantities": [1], "volume": 2}, "unknown field volume: use config, quantities"),
    ("cost/sweep", {"quantities": [1], "config": {"wage": 2}}, "unknown field wage"),
    ("scenario", {"shocks": {"fuel": 1}}, "unknown field fuel"),  # what the optimizer calls gas
    ("simulate", {"config": {"wage_hr": "20"}}, "wage_hr must be a number"),
    ("simulate", {"config": {"orders_per_hour": [2, "3"]}}, "orders_per_hour: each must be a number"),
    ("simulate", {"config": {"orders_per_hour": {"0": 2}}}, "orders_per_hour must be a list"),
    ("simulate", {"config": {"orders_per_hour": [0] * 25}}, "orders_per_hour must be a list of at most 24"),
    ("cost/sweep", {"quantities": [1] * 201}, "quantities must be a list of at most 200"),
    ("simulate", {"config": {"labor_mode": ["hand"]}}, "labor_mode must be 1 to 64 letters"),
    ("simulate", {"mode": "h" * 65}, "mode must be 1 to 64 letters"),
    ("simulate", {"seed": True}, "seed must be a number"),
    ("simulate", {"seed": 10**400}, "seed must be a number"),
    ("scenario", {"qty_per_day": 5e-324}, "qty_per_day must be a number up to 1,000,000,000 and not nearly 0"),
    ("simulate", {"config": {"orders_per_hour": [1e-300]}}, "orders_per_hour: each must be a number"),  # one order every never
    ("simulate", {"fold_ahead": 1}, "fold_ahead must be true or false"),
    ("proposals/1/approve", {"role": ["owner"], "reason": "r"}, "role must be"),
    ("proposals/1/reject", {"role": "owner", "reason": 5}, "reason must be text"),
    ("actions/buy_machine", {"role": "owner", "reason": "r", "input": {}}, "unknown field input: use role, reason, request_id, inputs"),
])
def test_only_the_fields_a_route_knows_and_only_their_types(path, body, says):
    assert says in refused(f"/api/{path}", body)


def test_the_config_takes_every_key_in_the_file_and_what_decisions_add():
    assert set(bodies.CONFIG) == {*json.loads(cost.ASSUMPTIONS_PATH.read_text()), "mode", "labor_mode"}


def test_null_is_the_same_as_left_out():
    body = {**dict.fromkeys(bodies.OPTIMIZE), "config": dict.fromkeys(bodies.CONFIG), "menu_price": 2}
    assert app.test_client().post("/api/optimize", json=body).status_code == 200


def test_every_action_and_response_has_its_fields():
    assert set(bodies.INPUTS) == set(actions.HANDLERS) and set(bodies.RESPONSES) == set(actions.RESPONSES)


SHOCK = {"shocks": {"pork": 0.1}}


@pytest.mark.parametrize("action,inputs,says", [
    ("buy_machine", {"to": "make"}, "unknown field to: use also_make"),
    ("buy_machine", {"also_make": "true"}, "also_make must be true or false"),
    ("buy_machine", {"also_make": 1}, "also_make must be true or false"),
    ("propose_change", {"action": "buy_machine", "inputs": {"also_make": "true"}}, "also_make must be true or false"),
    ("switch_mode", ["make"], "inputs must be an object"),
    ("order_supplies", {"ingredient": ["pork"], "lbs": 1}, "ingredient must be 1 to 64 letters"),
    ("change_recipe", {"pork_g": "12"}, "pork_g must be a number"),
    ("change_recipe", {"pork_g": 5, "min_pork_share": 0}, "unknown field min_pork_share"),  # no way around the rule
    ("change_rule", {"min_pork_share": "0.4"}, "min_pork_share must be a number"),
    ("change_rule", {"pork_g": 5}, "unknown field pork_g: use min_pork_share"),
    ("respond_to_shock", {"shocks": {"beef": 1}, "response": "absorb"}, "unknown field beef"),
    ("respond_to_shock", {**SHOCK, "response": "absorb", "pork_g": 12}, "unknown field pork_g: use shocks, response"),
    ("respond_to_shock", {**SHOCK, "response": {}}, "response must be 1 to 64 letters"),
    ("respond_to_shock", {**SHOCK, "response": "panic"}, "response must be one of"),
    ("propose_change", {"action": ["buy_machine"]}, "action must be 1 to 64 letters"),
    ("propose_change", {"action": "nope", "inputs": {}}, "action must be one of"),
    ("propose_change", {"action": "propose_change", "inputs": {"action": "buy_machine"}}, "action must be one of"),
    ("propose_change", {"action": "switch_mode", "inputs": {"to": "make", "x": 1}}, "unknown field x: use to"),
    ("propose_change", {"action": "respond_to_shock", "inputs": {**SHOCK, "response": "switch_mode", "pork_g": 1}}, "pork_g: use"),
])
def test_an_action_takes_only_its_own_inputs(action, inputs, says):
    assert says in refused(f"/api/actions/{action}", {"role": "owner", "reason": "r", "inputs": inputs})
    assert app.test_client().get("/api/decisions").json == []


@pytest.mark.parametrize("action", actions.HANDLERS)
def test_an_action_or_a_suggestion_of_it_still_goes_through(action):
    c, inputs = app.test_client(), VALID[action]
    if action != "propose_change":  # suggested first: done already, it would be refused
        suggested = {"role": "owner", "reason": "r", "inputs": {"action": action, "inputs": inputs}}
        assert c.post("/api/actions/propose_change", json=suggested).status_code == 200
    assert c.post(f"/api/actions/{action}", json={"role": "owner", "reason": "r", "inputs": inputs}).status_code == 200


def test_a_reason_is_at_most_500_characters():
    c = app.test_client()
    longest = "é\n" * 249 + " 🥟"
    assert c.post("/api/actions/buy_machine", json={"role": "owner", "reason": longest}).status_code == 200
    for bad in (longest + ".", " " * 501, "half a dumpling \ud83e", "\0"):
        for path in ("actions/switch_mode", "proposals/1/approve", "proposals/1/reject"):
            assert "reason must be text of at most 500 characters" in refused(f"/api/{path}", {"role": "owner", "reason": bad})
    assert [d["reason"] for d in c.get("/api/decisions").json] == [longest]


@pytest.mark.parametrize("path", ["objects/decision/١", "objects/decision/-1", "objects/decision/1.5",
                                  "objects/" + "a" * 65, "objects/ingredient/..%2f..%2fdb.py", "objects/ingredient/pork'%20OR%20'1",
                                  "objects/ingredient/%00", "prices/" + "9" * 9000])
def test_an_odd_id_in_the_address_is_a_plain_404(path):
    assert err(app.test_client().get(f"/api/{path}"), 404).startswith("The requested URL was not found")


def test_an_odd_id_can_not_be_posted_to_either():
    c, answer = app.test_client(), {"role": "owner", "reason": "r"}
    odd = [f"proposals/{i}/{say}" for i in (2**63, "١", -1, 1.5) for say in ("approve", "reject")]
    for path in (*odd, "actions/buy-machine", "actions/" + "a" * 65):
        err(c.post(f"/api/{path}", json=answer), 405)  # not 404: the page's own files are looked up at any address, by GET
    assert "not found" in err(c.post(f"/api/proposals/{'9' * 18}/approve", json=answer), 404)
    assert "role must be 1 to 64" in err(c.get("/api/objects/ingredient/pork?role=" + "a" * 65), 400)


@pytest.mark.parametrize("sent", ["[" * 30_000, "[" * 15_000 + "]" * 15_000, '{"config": ' * 2500 + "1" + "}" * 2500, "9" * 5000,
                                  '{"seed": ' + "9" * 5000 + "}"])
def test_a_body_nested_too_deep_or_with_an_endless_number_is_refused(sent):
    err(app.test_client().post("/api/simulate", data=sent, content_type="application/json"), 400)


def test_a_python_that_gives_up_on_deep_json_is_no_crash(monkeypatch):
    def give_up(*args, **kwargs):
        raise RecursionError
    monkeypatch.setattr(app.request_class, "get_json", give_up)
    assert "valid json" in refused("/api/simulate", [[]])


def test_sql_in_a_reason_is_only_text():
    c, reason = app.test_client(), "'); DROP TABLE decisions;--"

    def post(path, **inputs):
        r = c.post(f"/api/{path}", json={"role": "owner", "reason": reason, **inputs})
        assert r.status_code == 200, r.json
        return r.json["decision_id"]
    post("actions/order_supplies", inputs=VALID["order_supplies"])
    for answer in ("approve", "reject"):
        post(f"proposals/{post('actions/propose_change', inputs=VALID['propose_change'])}/{answer}")
    assert [d["reason"] for d in c.get("/api/decisions").json] == [reason] * 5
    assert c.get("/api/objects/ingredient/pork").json["history"][0]["reason"] == reason
    assert c.get("/api/objects/decision/5").status_code == 200
