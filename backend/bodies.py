"""What a POST body may hold: its fields, their json types and how long a text can be. Checked before anything else reads it.
Whether a value makes sense (a mode that exists, a price above 0) is up to the code that uses it."""
import re

import cost
import ontology
import optimize
import scenario
from errors import ApiError

# one value: its json types, what else has to hold, and both in words
NUMBER = ((int, float), lambda x: abs(x) <= cost.MAX, f"a number, at most {cost.MAX:,.0f} above or below 0")  # nan fails too
FLAG = ((bool,), lambda x: True, "true or false")
WORD = ((str,), re.compile(r"[A-Za-z0-9_-]{1,64}").fullmatch, "1 to 64 letters, digits, _ or -")  # an id, a choice or a month
TEXT = ((str,), lambda x: True, "text")

ANSWER = {"role": WORD, "reason": TEXT}
CONFIG = {**dict.fromkeys([*ontology.HOME, *ontology.GRAMS], NUMBER), "orders_per_hour": [NUMBER], "buy_case_price_date": WORD,
          "mode": WORD, "labor_mode": WORD}
SWEEP = {"config": CONFIG, "quantities": [NUMBER]}
SIMULATE = {"config": CONFIG, "mode": WORD, "seed": NUMBER, "fold_ahead": FLAG, "practice": WORD}
SCENARIO = {"shocks": dict.fromkeys(scenario.SHOCKABLE, NUMBER), "qty_per_day": NUMBER, "config": CONFIG}
OPTIMIZE = {"qty_per_day": NUMBER, "menu_price": NUMBER, "target_margin": NUMBER,
            "shocks": dict.fromkeys(optimize.SHOCKS, NUMBER), "config": CONFIG}


def check(x, want, name=""):
    """x holds only what want lists, each of its type, or a plain error. null is the same as left out, and a want of None
    is left to the code that uses it."""
    if x is None or want is None:
        return
    if isinstance(want, dict):
        if not isinstance(x, dict):
            raise ApiError(f"{name} must be an object")
        one = name.removesuffix("s")  # shocks -> shock pork
        for k, v in x.items():
            if k not in want:
                raise ApiError(f"unknown {one or 'field'} {k[:64]}: use {', '.join(want) or 'nothing'}")
            check(v, want[k], f"{one} {k}".strip())
    elif isinstance(want, list):
        if not isinstance(x, list):
            raise ApiError(f"{name} must be a list")
        for v in x:
            check(v, want[0], f"each of {name}")
    else:
        types, fits, words = want
        if type(x) not in types or not fits(x):  # not isinstance: true is an int to python
            raise ApiError(f"{name} must be {words}")
