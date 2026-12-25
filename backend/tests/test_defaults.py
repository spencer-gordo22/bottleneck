"""What the page says about the real data/assumptions.json and saved prices, unlike the other tests' made-up values.
If an assumption changes on purpose, change these with it."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import db as dbmod  # noqa: E402
import optimize  # noqa: E402


def test_the_machine_wins_only_while_its_operator_has_no_minimum_shift():
    dbmod.build()
    none, shift = (optimize.run(config={"operator_min_shift_hours": h}) for h in (0, 4))
    assert none["qty_per_day"] == 200
    assert none["best"] == "machine" and none["break_even_qty"]["machine"] == pytest.approx(93, abs=1)
    assert shift["best"] == "buy" and shift["break_even_qty"]["machine"] == pytest.approx(222, abs=3)
