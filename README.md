# bottleneck

Make-or-buy for a dumpling shop. The cost model, a 16-week price-shock scenario and a one-day service simulator
(after Brian Potter, *The Origins of Efficiency*) read prices from saved FRED csvs in `data/prices/`, and every
model value from `data/assumptions.json`. All of those values are null until sourced, and anything null is listed
as missing, never guessed. Every action goes into an append-only decision log.

Stack: Flask + SQLite (`backend/`), React + TypeScript + Vite (`frontend/`), deployed on Fly.

## Setup

```sh
python3 -m venv .venv && .venv/bin/pip install -r backend/requirements.txt
(cd frontend && npm install && npm run build)   # flask serves frontend/dist at /
git config core.hooksPath .githooks             # run every test before each commit and push
.venv/bin/flask --app backend/app run           # http://127.0.0.1:5000
```

- Tests: `.venv/bin/python -m pytest backend/tests` and `(cd frontend && npm test)`.
- Refresh prices: `.venv/bin/python backend/import_prices.py` downloads the csvs and reloads them into the local db,
  keeping the decision log. The app itself never calls FRED.
- `backend/tests/fixtures/example_config.json` holds fake values for tests only. Never copy it into `data/assumptions.json`.

## Routes

Every response is JSON. Errors are `{"ok": false, "error": "..."}` with 400, 403, 404, 405, 409 or 500.
Shapes are in `frontend/src/types.ts`, and the contract tests check every route against them.
`config` (optional) overrides values from `assumptions.json` for that call only.

| Route | Body | What it does |
|---|---|---|
| `GET /` | | The frontend. |
| `GET /api/summary` | | Headline: mode, make vs buy cost per dumpling now, break-even, simulator bottleneck, missing values. |
| `GET /api/assumptions` | | Every model value with unit, kind, source and note. |
| `GET /api/prices/<series>` | | One saved FRED series: `APU0000FD4101` pork, `APU0000701111` flour, `APU0000703112` beef, `WPU01130211` cabbage index, `GASREGW` gas. |
| `POST /api/cost/sweep` | `{quantities: [int], config?}` | Make and buy cost per dumpling at each dumplings-per-day volume, and the break-even. |
| `POST /api/scenario` | `{shocks: {pork?, flour?, cabbage?, gas?}, qty_per_day, config?}` | 16 weeks after a permanent price shock: weekly costs, inventory run-out, break-even before and after, learning curve. |
| `POST /api/simulate` | `{config?, mode?: "hand" \| "machine", seed?}` | One service day, fold → steam → serve: utilization, queues, waits, bottleneck, served vs ordered. |
| `POST /api/actions/<action>` | `{role, reason, inputs}` | Role-checked action, appended to the log with config, prices and expected costs. Actions below. |
| `POST /api/proposals/<id>/approve` | `{role, reason}` | Owner applies a proposal as its action. |
| `POST /api/proposals/<id>/reject` | `{role, reason}` | Owner rejects a proposal. |
| `GET /api/decisions` | | The whole decision log, newest first. Proposals include their status. |
| `GET /api/decisions/<id>/review` | | Saved expected cost vs today's prices with the same config, and whether the cheaper side flipped. |
| `POST /api/reset` | `{confirm: "reset"}` | Rebuilds the db and wipes the decision log, the one exception to append-only. Needs a `Reset-Token` header matching the `RESET_TOKEN` env var, else 403. Off when `RESET_TOKEN` isn't set. |

Actions (`role` is `owner`, `kitchen_manager` or `prep_cook`; there's no login, and any other role gets a 403):

| Action | Who | `inputs` | What it does |
|---|---|---|---|
| `buy_machine` | owner | `{}` | Switch folding to the machine. |
| `switch_mode` | owner | `{to: "make" \| "buy"}` | Make or buy the dumplings. |
| `respond_to_shock` | owner | `{shocks, response, ...}` | `absorb`, `raise_menu_price` (`menu_price_per_dumpling`), `change_recipe` (grams) or `switch_mode` (`to`). Logs the 16-week scenario. |
| `change_recipe` | owner, kitchen_manager | `{pork_g?, cabbage_g?, wrapper_g?, other_filling_g?}` | New grams. Rejected below `min_pork_share` (pork ÷ (pork + cabbage)). |
| `order_supplies` | owner, kitchen_manager | `{ingredient: "pork" \| "flour" \| "cabbage", lbs}` | Adds to inventory. Refused while that inventory is null. |
| `propose_change` | anyone | `{action, inputs?}` | Logged as proposed, changes nothing until the owner approves. |

## Deploy

```sh
fly deploy
```

To reset the live database, set a token first (this restarts the app), then send it as a `Reset-Token` header. Write it
with a hyphen: the server drops headers that have an underscore in the name.

```sh
fly secrets set RESET_TOKEN="$RESET_TOKEN"
curl -X POST https://bottleneck.fly.dev/api/reset -H "Reset-Token: $RESET_TOKEN" -H 'Content-Type: application/json' -d '{"confirm": "reset"}'
```

Run the reset once after the first deploy of the dumpling version. The volume still holds the drone database, and
every other route returns 500 until it's rebuilt. A fresh volume builds its database on the first request and
needs no reset. Later deploys keep the decision log and reload prices from the new csvs when the app starts.
