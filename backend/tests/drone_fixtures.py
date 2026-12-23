"""Drone-era test helpers still used by the simulator and action tests. Made-up values only."""
import itertools
import json

import db as dbmod

# deterministic simulator config: spreads 0, yield 1
SIM_CFG = {
    "layup_mode": "manual",
    "layup_manual_time_mean": 10, "layup_manual_time_spread": 0,
    "trim_time_mean": 8, "trim_time_spread": 0,
    "inspect_time_mean": 5, "inspect_time_spread": 0,
    "cure_batch_size": 4, "cure_cycle_time": 120, "cure_setup_time": 10, "cure_max_wait": 60,
    "yield": 1, "near_net_yield": 1, "minutes_per_day": 1440,
}
FLAT = [{"qty": 1, "price": 700}]
_ids = itertools.count()


def add_quote(tiers, lead_days=20, moq=None, part_type="frame"):
    conn = dbmod.get_db(write=True)
    qid = conn.execute(
        "INSERT INTO supplier_quotes (offer_id, part_type, price_tiers_json, lead_days, moq) VALUES (?, ?, ?, ?, ?)",
        (f"test-{next(_ids)}", part_type, json.dumps(tiers), lead_days, moq),
    ).lastrowid
    conn.commit()
    conn.close()
    return qid
