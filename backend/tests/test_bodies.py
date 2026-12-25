"""What a POST body may hold (bodies.py). Every refusal is a 400 with a plain reason."""
import json

import pytest

import bodies
import cost
from app import app
from test_actions import assume, shop  # noqa: F401  made-up values; shop = autouse db + prices + assumptions
from test_app import err


def refused(path, body):
    return err(app.test_client().post(path, json=body), 400)


@pytest.mark.parametrize("path,body,says", [
    ("cost/sweep", {"quantities": [1], "volume": 2}, "unknown field volume: use config, quantities"),
    ("cost/sweep", {"quantities": [1], "config": {"wage": 2}}, "unknown config wage"),
    ("scenario", {"shocks": {"fuel": 1}}, "unknown shock fuel"),  # what the optimizer calls gas
    ("simulate", {"config": {"wage_hr": "20"}}, "config wage_hr must be a number"),
    ("simulate", {"config": {"orders_per_hour": [2, "3"]}}, "each of config orders_per_hour must be a number"),
    ("simulate", {"config": {"orders_per_hour": {"0": 2}}}, "config orders_per_hour must be a list"),
    ("simulate", {"config": {"labor_mode": ["hand"]}}, "config labor_mode must be 1 to 64 letters"),
    ("simulate", {"mode": "h" * 65}, "mode must be 1 to 64 letters"),
    ("simulate", {"seed": True}, "seed must be a number"),
    ("simulate", {"seed": 10**400}, "seed must be a number"),
    ("simulate", {"fold_ahead": 1}, "fold_ahead must be true or false"),
    ("proposals/1/approve", {"role": ["owner"], "reason": "r"}, "role must be"),
    ("proposals/1/reject", {"role": "owner", "reason": 5}, "reason must be text"),
    ("actions/buy_machine", {"role": "owner", "reason": "r", "input": {}}, "unknown field input: use role, reason, inputs"),
])
def test_only_the_fields_a_route_knows_and_only_their_types(path, body, says):
    assert says in refused(f"/api/{path}", body)


def test_the_config_takes_every_key_in_the_file_and_what_decisions_add():
    assert set(bodies.CONFIG) == {*json.loads(cost.ASSUMPTIONS_PATH.read_text()), "mode", "labor_mode"}


def test_null_is_the_same_as_left_out():
    body = {**dict.fromkeys(bodies.OPTIMIZE), "config": dict.fromkeys(bodies.CONFIG), "menu_price": 2, "target_margin": 0.5}
    assert app.test_client().post("/api/optimize", json=body).status_code == 200
