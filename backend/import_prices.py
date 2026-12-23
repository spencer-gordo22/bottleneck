"""Download FRED price history to data/prices/. Run by hand; the app only reads the saved files.

    python backend/import_prices.py
"""
import csv
import urllib.request
from pathlib import Path

PRICES_DIR = Path(__file__).resolve().parent.parent / "data" / "prices"
FRED_URL = "https://fred.stlouisfed.org/graph/fredgraph.csv?id={}"

# units as fred labels them (fred.stlouisfed.org/series/<id>)
SERIES = {
    "APU0000FD4101": "USD/lb",  # all other pork, excl. canned ham and luncheon slices, us city avg, monthly
    "APU0000701111": "USD/lb",  # flour, white, all purpose, us city avg, monthly
    "APU0000703112": "USD/lb",  # ground beef, 100% beef, us city avg, monthly
    "WPU01130211": "index (1982=100)",  # ppi farm products: cabbage, not a price, monthly
    "GASREGW": "USD/gal",  # us regular all formulations gas price, weekly
}


def download(folder=PRICES_DIR):
    folder.mkdir(parents=True, exist_ok=True)
    for series in SERIES:
        with urllib.request.urlopen(FRED_URL.format(series), timeout=60) as r:
            (folder / f"{series}.csv").write_bytes(r.read())
        print(f"saved {series}")


def load_prices(db, folder=PRICES_DIR):
    """Load saved csvs into price_series. Missing values (fred writes "." or blank) are skipped."""
    rows = []
    for series, unit in SERIES.items():
        path = folder / f"{series}.csv"
        if not path.exists():
            continue
        with open(path, encoding="utf-8-sig", newline="") as f:
            for r in csv.DictReader(f):
                value = (r[series] or "").strip()
                if value in ("", "."):
                    continue
                rows.append((series, r["observation_date"], float(value), unit))
    db.executemany("INSERT INTO price_series (series, date, value, unit) VALUES (?, ?, ?, ?)", rows)
    db.commit()
    return len(rows)


if __name__ == "__main__":
    download()
    import db  # reload the new csvs into the local db now; its decision log is kept
    db.get_db().close()
