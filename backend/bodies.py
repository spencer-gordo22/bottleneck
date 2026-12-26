"""What a POST body may hold: its fields, their json types and how long a text or list can be. Checked before anything else
reads it. Whether a value makes sense (a mode that exists, a price above 0) is up to the code that uses it."""
import re

import actions
import cost
import ontology
import optimize
import scenario
from errors import ApiError

# one value: its json types, what else has to hold, and both in words
# nan fails too. the models divide by some of these, and by next to nothing that is infinity
NUMBER = ((int, float), lambda x: x == 0 or 1 / cost.MAX <= abs(x) <= cost.MAX,
          f"a number up to {cost.MAX:,.0f}, and at least {1 / cost.MAX:.9f} if it isn't 0")
FLAG = ((bool,), lambda x: True, "true or false")
WORD = ((str,), re.compile(r"[A-Za-z0-9_-]{1,64}").fullmatch, "1 to 64 letters, digits, _ or -")  # an id, a choice or a month
# counted as sent, spaces and all. sqlite can't hold half a surrogate pair, and its text functions stop at \0
REASON = ((str,), re.compile(r"[^\0\ud800-\udfff]{0,500}").fullmatch, "text of at most 500 characters")

SHOCKS, RECIPE, SWITCH = dict.fromkeys(scenario.SHOCKABLE, NUMBER), dict.fromkeys(actions.RECIPE, NUMBER), {"to": WORD}
# a response to a price change -> what it takes on top of the shocks
RESPONSES = {"absorb": {}, "raise_menu_price": {"menu_price_per_dumpling": NUMBER}, "change_recipe": RECIPE, "switch_mode": SWITCH}
INPUTS = {
    "buy_machine": {}, "switch_mode": SWITCH, "change_recipe": RECIPE, "order_supplies": {"ingredient": WORD, "lbs": NUMBER},
    "respond_to_shock": lambda x: {"shocks": SHOCKS, "response": WORD, **(_named(RESPONSES, x.get("response")) or {})},
    "propose_change": lambda x: {"action": WORD, "inputs": _named(SUGGESTED, x.get("action"))},
}
SUGGESTED = {a: i for a, i in INPUTS.items() if a != "propose_change"}

ANSWER = {"role": WORD, "reason": REASON}
CONFIG = {**dict.fromkeys([*ontology.HOME, *ontology.GRAMS], NUMBER), "orders_per_hour": [NUMBER, 24],  # the hours in a day
          "buy_case_price_date": WORD, "mode": WORD, "labor_mode": WORD}
SWEEP = {"config": CONFIG, "quantities": [NUMBER, 200]}  # each is priced on its own; the page sends about 45
SIMULATE = {"config": CONFIG, "mode": WORD, "seed": NUMBER, "fold_ahead": FLAG, "practice": WORD}
SCENARIO = {"shocks": SHOCKS, "qty_per_day": NUMBER, "config": CONFIG}
OPTIMIZE = {"qty_per_day": NUMBER, "menu_price": NUMBER,
            "shocks": dict.fromkeys(optimize.SHOCKS, NUMBER), "config": CONFIG}
OPTIMIZE_MANY = {"plans": [OPTIMIZE, 12]}  # the page sends 10 at most


def _named(table, name):
    return table.get(name) if isinstance(name, str) else None


def check(x, want, name=""):
    """x holds only what want lists, each of its type, or a plain error. null is the same as left out. want is None for an
    action that doesn't exist, which is refused by name next, and a function when it goes by what's in x."""
    if x is None or want is None:
        return
    if callable(want):
        want = want(x if isinstance(x, dict) else {})
    if isinstance(want, dict):
        if not isinstance(x, dict):
            raise ApiError(f"{name} must be an object")
        one = "" if name.startswith("each of ") else name.removesuffix("s")  # shocks -> shock pork. a plan's fields go by their own names
        for k, v in x.items():
            if k not in want:
                raise ApiError(f"unknown {one or 'field'} {k[:64]}: use {', '.join(want) or 'nothing'}")
            check(v, want[k], f"{one} {k}".strip())
    elif isinstance(want, list):
        each, most = want
        if not isinstance(x, list) or len(x) > most:
            raise ApiError(f"{name} must be a list of at most {most}")
        for v in x:
            check(v, each, f"each of {name}")
    else:
        types, fits, words = want
        if type(x) not in types or not fits(x):  # not isinstance: true is an int to python
            raise ApiError(f"{name} must be {words}")
