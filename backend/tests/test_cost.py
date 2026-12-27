import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import cost  # noqa: E402
import db as dbmod  # noqa: E402
from cost import (BUY_KEYS, GRAMS_PER_LB as G, CostError, buy_cost, crossings, make_cost, make_keys,  # noqa: E402
                  sweep)

# made-up test values and prices, not real-world numbers.
CFG = {
    "pork_g": 10, "cabbage_g": 10, "wrapper_g": 10, "other_filling_g": 10,
    "cabbage_usd_per_lb": 1, "other_filling_usd_per_lb": 1,
    "fold_rate_per_hr": 100, "wage_hr": 20, "min_shift_hours": 0, "max_shift_hours": 8, "folders": 1,  # no minimum or prep unless a test sets one
    "prep_cleanup_minutes_per_day": 0, "dough_mix_minutes": 0, "filling_mix_minutes": 0, "mix_batch_dumplings": 50,
    "machine_price": 1000, "machine_rate_per_hr": 500, "machine_life_years": 1, "open_days_per_year": 100,
    "machine_setup_clean_hours_per_day": 0, "machine_maintenance_pct_per_year": 0, "operator_min_shift_hours": 0,
    "hand_share": 0, "hand_scrap_pct": 0, "machine_scrap_pct": 0, "waste_pct": 0.1, "rent_energy_per_day": 50,
    "delivery_miles": 10, "truck_mpg": 20, "open_days_per_week": 5,
    "steamers": 1, "steamer_price": 300, "steamer_energy_per_day": 7,
    "make_deliveries_per_week": 1, "buy_deliveries_per_week": 2,
    "buy_case_price": 50, "buy_case_count": 100, "buy_dumpling_g": 40, "dough_water_share": 0,
    "buy_case_price_date": "2025-08",
    "passthrough_pct": 0.5, "passthrough_lag_months": 1,
}
# 2025-10 is missing for pork and flour, like the real fred data
PRICES = {
    cost.PORK: {"2025-08": 2, "2025-09": 2, "2025-11": 3, "2025-12": 4},
    cost.FLOUR: {"2025-08": 1, "2025-09": 1, "2025-11": 1, "2025-12": 1},
    cost.CABBAGE: {"2025-08": 100, "2025-09": 100, "2025-10": 100, "2025-11": 200, "2025-12": 200},
}
GAS = {"2025-12-01": 3, "2025-12-08": 4}
OCT_GAP = f"2025-10: no fred data for {cost.PORK}, {cost.FLOUR}, skipped (not filled)"


def set_prices(prices=PRICES, gas=GAS):
    conn = dbmod.get_db(write=True)
    conn.execute("DELETE FROM price_series")
    rows = [(s, m + "-01", v, "test") for s, ms in prices.items() for m, v in ms.items()]
    rows += [(cost.GAS, d, v, "test") for d, v in gas.items()]
    conn.executemany("INSERT INTO price_series (series, date, value, unit) VALUES (?, ?, ?, ?)", rows)
    conn.commit()
    conn.close()


@pytest.fixture(autouse=True)
def sandbox(tmp_path, monkeypatch):
    a = json.loads(cost.ASSUMPTIONS_PATH.read_text())
    for v in a.values():
        v["value"] = None
    p = tmp_path / "assumptions.json"
    p.write_text(json.dumps(a))
    monkeypatch.setattr(cost, "ASSUMPTIONS_PATH", p)
    dbmod.build()  # seeds the objects from the all-null file
    set_prices()


def test_make_by_hand_matches_hand_calculation():
    r = make_cost(CFG, 100)
    # latest pork 4, flour 1; cabbage at its own price; 10 g each
    ingredients = (10 * 4 + 10 * 1 + 10 * 1 + 10 * 1) / G
    assert r["breakdown"] == pytest.approx({
        "ingredients": ingredients,
        "labor": 20 / 100,
        "rent_energy": 50 / 100,
        "waste": ingredients * 0.1,
        "delivery": 4 * 10 / 20 * 1 / (100 * 5),  # latest gas 4
    })
    assert r["per_dumpling"] == pytest.approx(sum(r["breakdown"].values()))
    assert r["labor_hours_per_day"] == 1 and r["prices_as_of"]["pork"] == "2025-12-01"


def test_every_steamer_after_the_first_costs_its_energy_whether_you_make_or_buy():
    more = {**CFG, "steamers": 3}  # 7 a day each
    for cost_of in (make_cost, buy_cost):
        one, three = cost_of(CFG, 100), cost_of(more, 100)
        assert three["per_dumpling"] - one["per_dumpling"] == pytest.approx(2 * 7 / 100)
        kitchen = one["breakdown"].pop("rent_energy", 0)
        assert three["breakdown"].pop("rent_energy") == pytest.approx(kitchen + 2 * 7 / 100)
        assert three["breakdown"] == one["breakdown"]
    assert "rent_energy" not in buy_cost(CFG, 100)["breakdown"]
    volumes = [1, 100, 1000, 5000]
    assert sweep(more, volumes)["break_even_qty"] == pytest.approx(sweep(CFG, volumes)["break_even_qty"])


@pytest.mark.parametrize("bad", [0, 4, 1.5, True, "2", float("nan")])
def test_steamers_are_a_whole_number_from_1_to_3(bad):
    for cost_of in (make_cost, buy_cost):
        with pytest.raises(CostError, match="^steamers must be a whole number from 1 to 3$"):
            cost_of({**CFG, "steamers": bad}, 100)


def test_shift_minimum_kicks_in_at_low_volume():
    c = {**CFG, "min_shift_hours": 3}  # one 3 hour shift folds 300 at 100/hr
    day = lambda q: make_cost(c, q)["breakdown"]["labor"] * q  # noqa: E731
    assert day(10) == day(100) == pytest.approx(day(300)) == pytest.approx(3 * 20)  # the whole shift, however few
    assert day(400) == pytest.approx(4 * 20)  # past a full shift: the hours it takes
    assert make_cost(c, 10)["labor_hours_per_day"] == 3 and make_cost(c, 400)["labor_hours_per_day"] == 4
    assert cost.labor_bends(c) == [300] and cost.labor_bends({**c, "folders": 2}) == [600]
    assert day(100) == pytest.approx(make_cost({**c, "fold_rate_per_hr": 200}, 100)["breakdown"]["labor"] * 100)


def test_prep_fits_in_the_hand_shift_until_it_is_full():
    c = {**CFG, "min_shift_hours": 4, "prep_cleanup_minutes_per_day": 60}  # 3 hours left to fold 300 in, at 100/hr
    labor = lambda q, **more: make_cost({**c, **more}, q)["breakdown"]["labor"] * q  # noqa: E731
    assert labor(200) == labor(200, prep_cleanup_minutes_per_day=0) == pytest.approx(labor(300)) == pytest.approx(4 * 20)
    assert labor(301) == pytest.approx(4.01 * 20) and labor(400) == pytest.approx(5 * 20)
    assert cost.labor_bends(c) == [300] and cost.labor_bends({**c, "folders": 2}) == [700]  # one prep, however many fold
    assert labor(800, folders=2) == pytest.approx(9 * 20)
    assert labor(100, prep_cleanup_minutes_per_day=300) == pytest.approx(6 * 20)  # prep alone is longer than the shift
    assert cost.labor_bends({**c, "prep_cleanup_minutes_per_day": 300}) == []


def test_prep_is_extra_for_the_machines_operator():
    c = {**CFG, "labor_mode": "machine"}
    for q in (50, 200):
        rise = make_cost({**c, "prep_cleanup_minutes_per_day": 60}, q)["per_dumpling"] - make_cost(c, q)["per_dumpling"]
        assert rise == pytest.approx(20 / q)  # paid by the minute: an hour's wage over the day
    c = {**c, "prep_cleanup_minutes_per_day": 60, "machine_setup_clean_hours_per_day": 0.5, "operator_min_shift_hours": 3}
    assert cost.labor_bends(c) == pytest.approx([1.5 * 500])
    assert make_cost(c, 100)["labor_hours_per_day"] == 3 and make_cost(c, 1000)["labor_hours_per_day"] == 3.5


# made-up: half an hour of cleanup, and 24 minutes of mixing for every 60. that's 1/150 of an hour each: a folder at 100 an hour gets
# 60 done with their mixing, the machine at 500 gets 1500 / 13
MIXING = {"prep_cleanup_minutes_per_day": 30, "dough_mix_minutes": 10, "filling_mix_minutes": 14, "mix_batch_dumplings": 60}


def test_mixing_takes_longer_the_more_you_make_and_the_cleanup_doesnt():
    v = {**CFG, **MIXING}
    assert [cost.prep_hours(v, q) * 60 for q in (0, 60, 90, 120)] == pytest.approx([30, 54, 66, 78])  # half a batch, half the time
    for mode, rate in (("hand", 100), ("machine", 500)):
        r = make_cost({**v, "labor_mode": mode}, 120)
        assert r["labor_hours_per_day"] == pytest.approx(1.3 + 120 / rate)


def test_bends_and_the_most_a_day_with_mixing_worked_out_by_hand():
    c = {**CFG, **MIXING, "min_shift_hours": 4, "machine_setup_clean_hours_per_day": 0.5, "operator_min_shift_hours": 3}
    assert cost.labor_bends(c) == pytest.approx([3.5 * 60]) and cost.labor_bends({**c, "folders": 2}) == pytest.approx([7.5 * 60])
    assert cost.labor_bends({**c, "labor_mode": "machine"}) == pytest.approx([2 * 1500 / 13])
    assert [cost.staff({**c, "folders": n}, 1)["most_per_day"] for n in (1, 2)] == [450, 930]  # 7.5 and 15.5 hours
    assert [cost.staff(c, q)["needed"] for q in (450, 451, 930, 931)] == [1, 2, 2, 3]
    # 40% by hand. the folders mix for all of them: 0.4 / 100 + 1 / 150 of an hour each. the machine has 0.6 / 500 and no mixing
    assert cost.labor_bends({**c, "labor_mode": "mixed", "hand_share": 0.4}) == pytest.approx([3.5 / (0.8 / 75), 2.5 / 0.0012])


def test_every_folder_is_paid():
    c = {**CFG, "min_shift_hours": 3, "folders": 2}  # two shifts fold 600
    day = lambda q: make_cost(c, q)["breakdown"]["labor"] * q  # noqa: E731
    assert day(100) == pytest.approx(day(600)) == pytest.approx(2 * 3 * 20)
    assert day(800) == pytest.approx(8 * 20) and make_cost(c, 800)["labor_hours_per_day"] == 8  # 4 hours each


@pytest.mark.parametrize("shift", [4, 6, 8, 10])
def test_a_day_too_long_for_one_folder_takes_more(shift):
    c = {**CFG, "min_shift_hours": shift, "prep_cleanup_minutes_per_day": 60}
    for qty, folders in [(700, 1), (701, 2), (1500, 2), (2000, 3)]:  # 100 an hour, 8 hours a day at most
        work = 1 + qty / 100
        r = make_cost(c, qty)
        assert r["breakdown"]["labor"] * qty == pytest.approx(folders * max(shift, work / folders) * 20)
        assert r["labor_hours_per_day"] >= folders * shift
    assert make_cost({**c, "folders": 4}, 700)["labor_hours_per_day"] == max(4 * shift, 8)  # never fewer than the shop has


@pytest.mark.parametrize("folders", [1, 2, 3])
def test_more_folders_cost_no_more_when_a_shift_is_at_most_half_a_day(folders):
    # n folders are needed only past n - 1 full days, and that's already n shifts of 4 hours
    v = {**CFG, "min_shift_hours": 4, "prep_cleanup_minutes_per_day": 60, "folders": folders}
    assert all(cost.hand_hours(v, q) == max(folders * 4, 1 + q / 100) for q in range(1, 10_000))
    assert cost.labor_bends(v) == [(folders * 4 - 1) * 100]


def test_labor_bends_at_every_full_shift_and_jumps_at_every_folder_more():
    c = {**CFG, "min_shift_hours": 6}  # the 4th folder's 6 hours are full from the start
    assert cost.labor_bends(c) == pytest.approx([600, 800, 800, 1200, 1600, 1600, 1800])
    for prep in ({"prep_cleanup_minutes_per_day": 6}, MIXING):
        v = {**CFG, "fold_rate_per_hr": 218, "min_shift_hours": 8, **prep}
        before, after = cost.labor_bends(v)[::2], cost.labor_bends(v)[1::2]
        assert [cost.hand_hours(v, q) / 8 for q in before] == pytest.approx(range(1, 51))  # rounding doesn't add a folder
        assert [cost.hand_hours(v, q) / 8 for q in after] == pytest.approx(range(2, 52))  # so it ends, though the steps don't


def test_machine_spreads_its_price_over_life_and_volume():
    r = make_cost({**CFG, "labor_mode": "machine"}, 10)
    operator = 20 / 500  # wage over the machine's rate
    assert r["breakdown"]["labor"] == pytest.approx(1000 / (1 * 100 * 10) + operator)
    assert r["labor_hours_per_day"] == pytest.approx(10 / 500)
    assert make_cost({**CFG, "labor_mode": "machine"}, 20)["breakdown"]["labor"] == pytest.approx(0.5 + operator)


# made-up: price 1000 over 100 days = 10 a day, upkeep 10% a year = 1 a day, an hour of setup and cleaning = 20 a day
MACHINE = {**CFG, "machine_setup_clean_hours_per_day": 1, "machine_maintenance_pct_per_year": 0.1}


def test_machine_cost_includes_upkeep_and_operator_time():
    r = make_cost({**MACHINE, "labor_mode": "machine"}, 50)
    assert r["breakdown"]["labor"] * 50 == pytest.approx(10 + 1 + 20 + 20 * 50 / 500)
    assert r["labor_hours_per_day"] == pytest.approx(1 + 50 / 500)


def test_an_operator_with_a_minimum_shift_is_paid_all_of_it():
    c = {**MACHINE, "labor_mode": "machine", "operator_min_shift_hours": 3}  # an hour of setup, then 2 hours fold 1000
    hours = lambda q: make_cost(c, q)["labor_hours_per_day"]  # noqa: E731
    assert hours(10) == hours(1000) == 3 and hours(1500) == 4
    assert make_cost(c, 10)["breakdown"]["labor"] * 10 == pytest.approx(10 + 1 + 3 * 20)


# made-up: 40% by hand. an hour of prep, half an hour of setup, and the machine is 11 a day with its upkeep
MIXED = {**MACHINE, "labor_mode": "mixed", "hand_share": 0.4, "prep_cleanup_minutes_per_day": 60, "machine_setup_clean_hours_per_day": 0.5,
         "min_shift_hours": 3}


def test_making_with_both_worked_out_by_hand():
    def day(q, **more):
        r = make_cost({**MIXED, **more}, q)
        return r["labor_hours_per_day"], r["breakdown"]["labor"] * q
    # 1000: 400 by hand take 1 + 4 = 5 hours, 600 by machine 0.5 + 600 / 500 = 1.7. 6.7 hours x 20 + 11
    assert day(1000) == pytest.approx((6.7, 145))
    # 100: 40 by hand take 1.4 hours, paid 3. 60 by machine take 0.62, or 2 with a minimum for the operator
    assert day(100) == pytest.approx((3.62, 83.4))
    assert day(100, operator_min_shift_hours=2) == pytest.approx((5, 111))
    # 2000: 800 by hand take 9 hours, too long for one, so two shifts of 7. 1200 by machine take 2.9
    assert day(2000, min_shift_hours=7) == pytest.approx((16.9, 349))
    # the folders mix for all 1000, 400 minutes, and clean up for 30: 4 + 43 / 6 hours next to the machine's 1.7
    assert day(1000, **MIXING) == pytest.approx((5.7 + 43 / 6, 20 * (5.7 + 43 / 6) + 11))
    both = make_cost(MIXED, 100)
    machine = make_cost({**MIXED, "labor_mode": "machine"}, 100)
    assert {k: x for k, x in both["breakdown"].items() if k != "labor"} == {k: x for k, x in machine["breakdown"].items() if k != "labor"}


def test_mixed_labor_bends_where_either_shift_is_full():
    c = {**MIXED, "operator_min_shift_hours": 2}
    # by hand 200 fill the 3 hours, 40% of 500. by machine 750 fill the 2 hours, 60% of 1250
    assert cost.labor_bends(c) == pytest.approx([500, 1250])
    hours = lambda q: make_cost(c, q)["labor_hours_per_day"]  # noqa: E731
    # 500 by hand take 6 hours next to those 2; 900 by hand 10 next to 1350 by machine in 3.2
    assert hours(10) == hours(500) == 5 and hours(1250) == pytest.approx(8) and hours(2250) == pytest.approx(13.2)
    c = {**c, "min_shift_hours": 7}  # 700 fill a folder's day, and the next one more is a second folder's whole shift
    full, more = cost.labor_bends(c)[2:4]
    assert (full, more) == pytest.approx((1750, 1750)) and hours(1) == 9
    assert make_cost(c, more)["labor_hours_per_day"] - make_cost(c, full)["labor_hours_per_day"] == pytest.approx(6, abs=1e-6)
    assert max(cost.labor_bends({**MIXED, "hand_share": 1e-9}), default=0) <= cost.MAX  # no volume the model refuses


def test_none_by_hand_is_the_machine_and_all_by_hand_is_hand():
    for share, way in ((0, "machine"), (1, "hand")):
        c = {**MIXED, "hand_share": share}
        assert make_cost(c, 300) == make_cost({**c, "labor_mode": way}, 300) and make_cost(c, 300)["labor_mode"] == way
        assert cost.labor_bends(c) == cost.labor_bends({**c, "labor_mode": way})
        assert sweep(c, [100, 300]) == sweep({**c, "labor_mode": way}, [100, 300])
    # with next to nothing by hand someone is still paid a 3 hour shift for it, and does the operator's hour of prep in it
    near = lambda share: make_cost({**MIXED, "hand_share": share}, 1000)["labor_hours_per_day"]  # noqa: E731
    assert near(1e-9) == pytest.approx(cost.machine_hours(MIXED, 1000) - 1 + 3)
    assert near(1 - 1e-9) == pytest.approx(cost.hand_hours(MIXED, 1000) + 0.5)  # the machine is still set up and cleaned


@pytest.mark.parametrize("share", [-0.1, 1.1, True, "0.5", float("nan")])
def test_the_share_by_hand_is_from_0_to_1(share):
    with pytest.raises(CostError, match="hand_share must be a number from 0 to 1"):
        make_cost({**MIXED, "hand_share": share}, 100)


# shifts cost less a day (0-20) than the machine (31), and prep takes as long either way
@pytest.mark.parametrize("shift,folders,prep", [(0, 1, 0), (1, 1, 0), (0.5, 2, 0), (1, 1, 0.5), (0, 1, 2)])
def test_payback_is_where_hand_and_machine_cost_the_same(shift, folders, prep):
    c = {**MACHINE, "min_shift_hours": shift, "folders": folders, "prep_cleanup_minutes_per_day": 60 * prep}
    by = lambda mode, q: make_cost({**c, "labor_mode": mode}, q)["per_dumpling"]  # noqa: E731
    q = cost.machine_payback(c)["qty"]
    assert q == pytest.approx(31 / (20 / 100 - 20 / 500))
    assert by("machine", q) == pytest.approx(by("hand", q))
    assert by("machine", q - 1) > by("hand", q - 1) and by("machine", q + 1) < by("hand", q + 1)
    assert sweep(c, [100])["machine_payback"] == {"qty": q, "until": None, "again": None, "missing": []}


def test_payback_counts_the_operators_whole_shift():
    c = {**MACHINE, "operator_min_shift_hours": 3}  # 11 + 3 hours of pay = 71 a day, by hand 0.2 each
    q = cost.machine_payback(c)["qty"]
    assert q == pytest.approx(71 / 0.2)
    assert make_cost({**c, "labor_mode": "machine"}, q)["per_dumpling"] == pytest.approx(make_cost(c, q)["per_dumpling"])
    assert cost.machine_payback({**c, "min_shift_hours": 3})["qty"] > 0  # not cheaper than a hand shift of 60 a day
    assert cost.machine_payback({**c, "min_shift_hours": 4})["qty"] == 0
    c = {**c, "prep_cleanup_minutes_per_day": 60}  # inside the operator's shift, on top of the folder's time
    q = cost.machine_payback(c)["qty"]
    assert q == pytest.approx((71 - 20) / 0.2)
    assert make_cost({**c, "labor_mode": "machine"}, q)["per_dumpling"] == pytest.approx(make_cost(c, q)["per_dumpling"])


def test_payback_with_mixing_worked_out_by_hand():
    assert cost.machine_payback({**MACHINE, **MIXING})["qty"] == pytest.approx(31 / (20 / 100 - 20 / 500))  # mixing takes as long either way
    # 11 + 5 hours of pay = 111 a day for the machine, by hand 10 of cleanup and 20 an hour for every 60
    assert cost.machine_payback({**MACHINE, **MIXING, "operator_min_shift_hours": 5})["qty"] == pytest.approx((111 - 10) / 20 * 60)


@pytest.mark.parametrize("shop", [
    {}, {"min_shift_hours": 4, "operator_min_shift_hours": 5}, {"min_shift_hours": 7, "folders": 2, "machine_price": 18_000},
    {"min_shift_hours": 8, "machine_price": 18_000, "operator_min_shift_hours": 6, "prep_cleanup_minutes_per_day": 0},
    {"min_shift_hours": 10, "machine_rate_per_hr": 80, "machine_price": 12_000}, {"mix_batch_dumplings": 7, "min_shift_hours": 6, "machine_price": 9000},
])
def test_bends_the_most_a_day_and_payback_match_trying_every_volume(shop):
    c = {**MACHINE, **MIXING, "hand_share": 0.4, **shop}
    hours = {"hand": cost.hand_hours, "machine": cost.machine_hours, "mixed": cost.mixed_hours}
    day = {m: [f(c, q) for q in range(2000)] for m, f in hours.items()}
    for mode, h in day.items():
        bends = cost.labor_bends({**c, "labor_mode": mode})
        bent = [q for q in range(1, 1999) if abs(h[q - 1] + h[q + 1] - 2 * h[q]) > 1e-9]
        assert all(any(abs(q - x) <= 1 for x in bends) for q in bent)  # none is missed, and none is made up
        assert all(any(abs(q - x) <= 1 for q in bent) for x in bends if 1 < x < 1998)
    most = cost.staff(c, 1)["most_per_day"]
    assert [cost.staff(c, q)["needed"] - c["folders"] for q in (most, most + 1)] == [0, 1]
    cheaper = next(q for q in range(2000) if cost._machine_fixed(c) + 20 * day["machine"][q] < 20 * day["hand"][q])
    assert cheaper - 1 <= cost.machine_payback(c)["qty"] <= cheaper


def test_payback_isnt_zero_when_a_free_machine_only_ties():
    c = {**CFG, "machine_price": 0, "min_shift_hours": 3, "operator_min_shift_hours": 3}  # both 60 a day at low volume
    assert cost.machine_payback(c)["qty"] == pytest.approx(300)  # hand's shift is full there, the machine's isn't


@pytest.mark.parametrize("rate", [500, 100])  # even a machine no faster than a folder
def test_payback_can_be_where_it_takes_one_folder_more(rate):
    c = {**MACHINE, "machine_price": 18_000, "machine_rate_per_hr": rate, "min_shift_hours": 10}
    q = cost.machine_payback(c)["qty"]  # 218 a day and its folding, by hand 200 up to a full day of 800, then 400
    assert q == pytest.approx(800)
    by = lambda mode, q: make_cost({**c, "labor_mode": mode}, q)["per_dumpling"]  # noqa: E731
    assert by("machine", q - 1) > by("hand", q - 1) and by("machine", q + 1) < by("hand", q + 1)


def test_payback_at_any_volume_never_and_missing():
    c = {**MACHINE, "min_shift_hours": 2}  # a hand shift is 40 a day, the machine 31
    assert cost.machine_payback(c)["qty"] == cost.machine_payback({**c, "min_shift_hours": 1, "folders": 2})["qty"] == 0
    assert all(make_cost({**c, "labor_mode": "machine"}, q)["per_dumpling"] < make_cost(c, q)["per_dumpling"] for q in (1, 200, 5000))
    assert cost.machine_payback({**MACHINE, "machine_rate_per_hr": 100}) == {"qty": None, "until": None, "again": None, "missing": []}  # no faster than hand
    assert cost.machine_payback({**MACHINE, "machine_price": None}) == {"qty": None, "until": None, "again": None, "missing": ["machine_price"]}


def test_buy_case_delivery_and_passthrough():
    r = buy_cost(CFG, 100)
    # basket 2025-08: pork 2, flour 1, cabbage 1 * 100/200 -> 45 g-usd; 2025-11 (latest 12 - lag 1): 60
    move = (60 - 45) / G
    assert r["passthrough"] == {"from": "2025-08", "to": "2025-11", "ingredient_change_usd": pytest.approx(move)}
    assert r["breakdown"] == pytest.approx({
        "case": 0.5,
        "delivery": 4 * 10 / 20 * 2 / (100 * 5),
        "passthrough": 0.5 * move,
    })
    assert r["per_dumpling"] == pytest.approx(sum(r["breakdown"].values()))
    assert r["notes"] == [OCT_GAP]


def test_buy_is_scaled_to_our_dumpling_weight():
    # ours weigh 40 g; theirs half that, so one of ours costs two of theirs. the passthrough is on the ingredients in one of ours
    same, light = buy_cost(CFG, 100)["breakdown"], buy_cost({**CFG, "buy_dumpling_g": 20}, 100)["breakdown"]
    assert light["case"] == pytest.approx(2 * same["case"]) == pytest.approx(1.0)
    assert light["passthrough"] == same["passthrough"]
    assert light["delivery"] == same["delivery"]  # deliveries per week don't depend on dumpling size


@pytest.mark.parametrize("change", [{"buy_case_price_date": "2025-10"}, {"passthrough_lag_months": 2}])
def test_passthrough_end_on_october_2025_is_left_blank(change):
    r = buy_cost({**CFG, **change}, 100)
    assert r["passthrough"]["ingredient_change_usd"] is None
    assert r["breakdown"]["passthrough"] is None and r["per_dumpling"] is None
    assert any(n.startswith("2025-10: ") and n.endswith("passthrough left blank") for n in r["notes"])


def test_no_passthrough_before_the_lag_has_passed():
    r = buy_cost({**CFG, "buy_case_price_date": "2025-11"}, 100)
    assert r["breakdown"]["passthrough"] == 0 and "not after" in r["notes"][0]


def test_gas_moves_both_sides():
    before = make_cost(CFG, 100)["breakdown"]["delivery"], buy_cost(CFG, 100)["breakdown"]["delivery"]
    set_prices(gas={**GAS, "2025-12-15": 8})
    after = make_cost(CFG, 100)["breakdown"]["delivery"], buy_cost(CFG, 100)["breakdown"]["delivery"]
    assert after == pytest.approx((before[0] * 2, before[1] * 2))


def test_sweep_finds_break_even():
    r = sweep(CFG, [300, 100, 400, 200])
    assert [p["qty"] for p in r["points"]] == [100, 200, 300, 400]
    assert [p["cheaper"] for p in r["points"]] == ["buy", "buy", "buy", "make"]

    def diff(q):  # make - buy per dumpling, from the hand calculations above
        make = 77 / G + 0.2 + 50 / q + 4 * 10 / 20 * 1 / (q * 5)
        buy = 0.5 + 0.5 * (60 - 45) / G + 4 * 10 / 20 * 2 / (q * 5)
        return make - buy
    (be,) = r["break_even_qty"]
    assert be == pytest.approx(300 + 100 * diff(300) / (diff(300) - diff(400)))
    assert r["notes"] == [OCT_GAP]


def test_sweep_reads_the_objects_once_however_many_volumes(monkeypatch):
    reads, real = [], cost._assumptions
    monkeypatch.setattr(cost, "_assumptions", lambda: reads.append(1) or real())
    sweep(CFG, [100])
    one = len(reads)
    sweep(CFG, list(range(100, 200)))
    assert len(reads) == 2 * one


def test_sweep_with_blank_passthrough_has_no_break_even():
    r = sweep({**CFG, "buy_case_price_date": "2025-10"}, [100, 200])
    assert all(p["buy_per_dumpling"] is None and p["cheaper"] is None for p in r["points"])
    assert r["break_even_qty"] == [] and r["notes"]


def test_crossings_interpolates():
    assert crossings([(0, 10), (10, -10)]) == [5]
    assert crossings([(0, 1), (10, 2)]) == []
    assert crossings([(0, 3), (10, 0), (20, -3)]) == [10]


def test_missing_values_are_all_listed():
    with pytest.raises(CostError) as e:
        make_cost({}, 100)
    assert all(k in str(e.value) for k in make_keys("hand"))
    with pytest.raises(CostError, match="missing assumptions: .*buy_case_price"):
        sweep({k: v for k, v in CFG.items() if k != "buy_case_price"}, [10])


def machine_cost(c, q):
    return make_cost({**c, "labor_mode": "machine"}, q)


def mixed_cost(c, q):
    return make_cost({**c, "labor_mode": "mixed"}, q)


@pytest.mark.parametrize("fn,keys", [(make_cost, make_keys("hand")), (machine_cost, make_keys("machine")),
                                     (mixed_cost, make_keys("mixed")), (buy_cost, BUY_KEYS)])
def test_key_lists_match_what_the_model_reads(fn, keys):
    only = {k: {**CFG, "hand_share": 0.5}[k] for k in keys}
    fn(only, 100)  # the listed keys are enough
    for k in keys:
        with pytest.raises(CostError, match=k):
            fn({**only, k: None}, 100)  # and each one is needed


def test_dough_water_counts_in_our_weight_but_costs_nothing():
    wet = {**CFG, "dough_water_share": 2}  # 20 g of water on the 10 g of flour: 60 g finished instead of 40
    assert buy_cost(wet, 100)["breakdown"]["case"] == pytest.approx(1.5 * buy_cost(CFG, 100)["breakdown"]["case"])
    assert make_cost(wet, 100) == make_cost(CFG, 100)
    assert "dough_water_share" not in make_keys("hand") + make_keys("machine")


@pytest.mark.parametrize("change,grams", [({"wrapper_g": 14}, 6), ({"cabbage_g": 14}, 4), ({"pork_g": 14}, 4), ({"other_filling_g": 14}, 4)])
def test_a_heavier_recipe_takes_more_frozen_food_to_match(change, grams):
    c = {**CFG, "dough_water_share": 0.5}  # 10 g each and 5 g of water: 45 g. more flour brings half its weight in water
    before, after = (buy_cost(x, 100)["breakdown"]["case"] for x in (c, {**c, **change}))
    assert (before, after) == pytest.approx((0.5 * 45 / 40, 0.5 * (45 + grams) / 40))


def test_every_key_is_in_assumptions_json():
    a = json.loads((Path(cost.__file__).resolve().parent.parent / "data" / "assumptions.json").read_text())
    assert set(make_keys("mixed") + BUY_KEYS) <= set(a)


@pytest.mark.parametrize("fn,bad", [
    (make_cost, {"wage_hr": -1}), (make_cost, {"truck_mpg": 0}), (make_cost, {"mix_batch_dumplings": 0}), (make_cost, {"pork_g": "10"}),
    (make_cost, {"labor_mode": "robot"}), (buy_cost, {"buy_case_price_date": "2025-13"}),
    (buy_cost, {"buy_case_price_date": "1999-12"}), (buy_cost, {"buy_case_price_date": "٢٠٢٥-٠١"}),
    (buy_cost, {"buy_case_price_date": 202508}), (buy_cost, {"passthrough_lag_months": 1.5}),
])
def test_bad_values_are_rejected(fn, bad):
    with pytest.raises(CostError, match=next(iter(bad))):
        fn({**CFG, **bad}, 100)


def test_bad_volume_and_no_prices():
    for q in (0, -1, True, "5"):
        with pytest.raises(CostError, match="qty_per_day"):
            make_cost(CFG, q)
    for bad in (None, [], ["a"], [1.5], [0]):
        with pytest.raises(CostError, match="quantities"):
            sweep(CFG, bad)
    set_prices(prices={}, gas={})
    with pytest.raises(CostError, match="import_prices.py"):
        make_cost(CFG, 100)


def test_learning_doubling_cuts_time_by_learning_rate():
    # learning_rate = share of time saved per doubling: 0.2 -> each doubling leaves 80% of the time
    time = lambda n: 1 / cost.learned_fold_rate(100, n, 50, 0.2)  # noqa: E731  made-up values
    assert time(50) == pytest.approx(1 / 100)
    assert time(100) == pytest.approx(time(50) * 0.8)
    assert time(200) == pytest.approx(time(50) * 0.8 ** 2)
    assert cost.learned_fold_rate(100, 400, 50, 0) == 100  # 0 = no learning


@pytest.mark.parametrize("lr,fb", [(1, 50), (-0.1, 50), (True, 50), (0.2, 0), (0.2, None)])
def test_learning_rejects_bad_values(lr, fb):
    with pytest.raises(CostError):
        cost.learned_fold_rate(100, 100, fb, lr)


def test_folding_can_not_get_faster_than_any_real_input():
    for lr, folded in ((0.9999999, 1e12), (0.99, 1e6)):  # one too big for a float, one only past MAX
        with pytest.raises(CostError, match="too fast to be real"):
            cost.learned_fold_rate(100, folded, 1e-9, lr)


def test_payback_says_where_hand_costs_less_again_for_good():
    # the machine saves an 8 hour shift, but folds no faster than half a folder: 31 a day and 0.4 each, by hand 160 and later 0.2
    c = {**MACHINE, "min_shift_hours": 8, "machine_rate_per_hr": 50}
    by = lambda mode, q: make_cost({**c, "labor_mode": mode}, q)["per_dumpling"]  # noqa: E731
    wins = [q for q in range(1, 2000) if by("machine", q) < by("hand", q)]
    got = cost.machine_payback(c)
    assert got["qty"] == 0 and wins[0] == 1 and wins[-1] <= got["until"] <= wins[-1] + 1


@pytest.mark.parametrize("way,bad", [("hand", {"hand_scrap_pct": 0.2}), ("machine", {"machine_scrap_pct": 0.2}),
                                     ("mixed", {"hand_scrap_pct": 0.35, "machine_scrap_pct": 0.1})])  # 0.4 x 0.35 + 0.6 x 0.1 = 0.2
@pytest.mark.parametrize("sold", [100, 2000])  # inside the shifts, and well past them
def test_selling_80_takes_the_day_of_making_100(way, bad, sold):
    c = {**MIXED, "labor_mode": way}
    good, made = make_cost({**c, **bad}, sold), make_cost(c, sold / 0.8)
    assert good["per_dumpling"] * sold == pytest.approx(made["per_dumpling"] * sold / 0.8) == pytest.approx(sum(good["breakdown"].values()) * sold)
    assert good["labor_hours_per_day"] == pytest.approx(made["labor_hours_per_day"])
    for daily in ("rent_energy", "delivery"):  # no more of it for the bad ones
        assert good["breakdown"][daily] == make_cost(c, sold)["breakdown"][daily]
    other = {"hand": "machine", "machine": "hand"}.get(way)
    assert other is None or make_cost({**c, **bad, "labor_mode": other}, 100) == make_cost({**c, "labor_mode": other}, 100)
    assert buy_cost({**c, **bad}, 100) == buy_cost(c, 100)


def test_bad_dumplings_are_held_from_0_to_half():
    each = lambda bad: make_cost({**CFG, "hand_scrap_pct": bad}, 100)["per_dumpling"]  # noqa: E731
    assert (each(-0.1), each(0.9)) == (each(0), each(0.5)) and each(0.5) == pytest.approx(2 * make_cost(CFG, 200)["per_dumpling"])
    # 800 folded a day each, half of them good
    assert [cost.staff({**CFG, "hand_scrap_pct": 0.5}, q) for q in (400, 401)] == [{"folders": 1, "most_per_day": 400, "needed": n} for n in (1, 2)]
    for bad in ("0.1", True):
        with pytest.raises(CostError, match="hand_scrap_pct must be a number from 0 to 0.5"):
            each(bad)


@pytest.mark.parametrize("bad,turns", [(0, 1), (0.4, 3), (0.5, 2)])  # the machine wins, then by hand, then the machine again or not
def test_payback_with_bad_dumplings_matches_trying_every_volume(bad, turns):
    c = {**MACHINE, "min_shift_hours": 8, "max_shift_hours": 16, "machine_scrap_pct": bad, "machine_price": 100}
    by = lambda mode, q: make_cost({**c, "labor_mode": mode}, q)["per_dumpling"]  # noqa: E731
    wins = [by("machine", q) < by("hand", q) for q in range(1, 3000)]
    got = cost.machine_payback(c)
    tried = [0, *(q + 1 for q in range(1, len(wins)) if wins[q] != wins[q - 1])]  # the first volume of each stretch
    assert wins[0] and len(tried) == turns
    assert [x is None or t - 1 <= x <= t for x, t in zip((got["qty"], got["until"], got["again"]), [*tried, None, None])] == [True] * 3 and got["qty"] == 0
    assert [x is None for x in (got["until"], got["again"])] == [turns < 2, turns < 3]


def test_a_bend_past_the_most_a_day_is_left_out():
    c = {**MACHINE, "machine_rate_per_hr": 1e9, "operator_min_shift_hours": 3}  # the operator's shift is full at 3 billion a day
    assert cost.machine_payback(c)["qty"] > 0
