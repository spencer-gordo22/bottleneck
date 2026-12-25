import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import app  # noqa: E402,F401  starting the app builds the seed
import cost  # noqa: E402
import db as dbmod  # noqa: E402
import import_prices  # noqa: E402
import ontology  # noqa: E402


def test_the_seed_is_the_original_shop():
    assert dbmod.SEED.is_relative_to(tempfile.gettempdir())
    conn = dbmod.get_db(path=dbmod.SEED)
    try:
        assert conn.execute("SELECT COUNT(*) FROM decisions").fetchone()[0] == 0
        shop = ontology.config(conn)
        assert shop.pop("mode") == "buy" and "labor_mode" not in shop  # frozen in use, no machine
        assert shop == {k: a["value"] for k, a in json.loads(cost.ASSUMPTIONS_PATH.read_text()).items()}
        assert {s for (s,) in conn.execute("SELECT DISTINCT series FROM price_series")} == set(import_prices.SERIES)
        counts = dict(conn.execute("SELECT type, COUNT(*) FROM objects GROUP BY type").fetchall())
        assert counts == {t: len(ids) for t, ids in ontology.NAMES.items()}
    finally:
        conn.close()
