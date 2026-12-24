# bottleneck

Should a dumpling shop make its own dumplings or buy them frozen? This app works out what each one costs, what happens
when prices change, and which kitchen step gets busy first. The ideas come from Brian Potter's *The Origins of
Efficiency*. The shop is stored as an ontology: things (pork, the recipe, the fold station) and the links between them.
The models read their numbers from those things, and every decision you make updates them.

It's Flask and SQLite in `backend/`, React and TypeScript in `frontend/`, and it runs on Fly.

## Run it

```sh
python3 -m venv .venv && .venv/bin/pip install -r backend/requirements.txt
(cd frontend && npm install && npm run build)
.venv/bin/flask --app backend/app run
```

Then open http://127.0.0.1:5000. The database gets made the first time you load the page.

To run the tests:

```sh
.venv/bin/python -m pytest backend/tests
(cd frontend && npm test)
```

`git config core.hooksPath .githooks` runs them before every commit and push.

## Where the numbers come from

`data/assumptions.json` has every input with its unit and source, marked sourced, observed or assumed. Store prices are
FRED csvs in `data/prices/`. To download new ones, run `.venv/bin/python backend/import_prices.py`.

Both get loaded when the app starts. If a decision changed a number, the decision wins over the file.

## Objects and links

| Object | What it is |
|---|---|
| `shop` | dumplings a day, days open, rent, menu price, orders |
| `ingredient` | pork, flour, cabbage, other filling |
| `recipe` | the house dumpling |
| `supplier` | one for frozen dumplings, one for ingredients |
| `dumpling` | the frozen dumpling you'd buy |
| `station` | fold, steam, serve |
| `price_series` | the five FRED price histories |
| `role` | owner, kitchen manager, prep cook |
| `action` | the six things people can do, with their rules |
| `machine` | shows up once you buy one |
| `decision` | one for every logged decision |

| Link | From → to |
|---|---|
| `uses` | recipe → ingredient, with the grams |
| `priced_by` | ingredient → price series |
| `bought_from` | ingredient → supplier |
| `sells` | supplier → frozen dumpling |
| `can_do` | role → action |
| `can_change` | action → the types of object it can change |
| `installed_at` | machine → station |
| `changed` | decision → whatever it changed |
| `responds_to` | decision → the price series that moved |

## Roles and actions

There's no login. You pick a role, and the server checks its `can_do` links before doing anything.

| Action | Who can do it | What to send in `inputs` |
|---|---|---|
| `buy_machine` | owner | nothing |
| `switch_mode` | owner | `to`: `make` or `buy` |
| `respond_to_shock` | owner | `shocks`, and a `response`: `absorb`, `raise_menu_price`, `change_recipe` or `switch_mode` |
| `change_recipe` | owner, kitchen manager | any of `pork_g`, `cabbage_g`, `wrapper_g`, `other_filling_g` |
| `order_supplies` | owner, kitchen manager | `ingredient` (pork, flour or cabbage) and `lbs` |
| `propose_change` | anyone | `action` and its `inputs`; nothing changes until the owner approves |

Every action needs a reason. The log can't be edited, only added to.

## Routes

| Route | What it does |
|---|---|
| `GET /` | the page |
| `GET /api/summary` | cost to make (by hand or by machine, whichever is cheaper), cost to buy, break-even, the same by hand only, busiest step |
| `GET /api/assumptions` | the assumptions file |
| `GET /api/prices/<series>` | one price history |
| `GET /api/objects` | object types and how many of each |
| `GET /api/objects/<type>` | every object of one type |
| `GET /api/objects/<type>/<id>` | one object: numbers, sources, links, history. Add `?role=owner` to see what that role can do |
| `POST /api/cost/sweep` | cost at each volume. Send `quantities` |
| `POST /api/scenario` | 16 weeks after a price change. Send `shocks` and `qty_per_day` |
| `POST /api/simulate` | one day in the kitchen. Send `mode` (`hand` or `machine`) and `seed` if you want. `dumplings_folded` in `config` is how practiced the folder is: 0 is new, left out is experienced |
| `POST /api/actions/<action>` | do an action. Send `role`, `reason` and `inputs` |
| `POST /api/proposals/<id>/approve` | owner says yes. Send `role` and `reason` |
| `POST /api/proposals/<id>/reject` | owner says no. Send `role` and `reason` |
| `GET /api/decisions` | the decision log, newest first |
| `GET /api/decisions/<id>/review` | an old decision checked against today's prices |
| `POST /api/reset` | wipes the decision log and rebuilds the database. Needs the token below |

The three model routes also take a `config` if you want to try different numbers without saving them.

## Deploy and reset

`fly deploy` puts it live and keeps the decision log.

Reset is off until you set a token:

```sh
fly secrets set RESET_TOKEN=pick-something-long
curl -X POST https://bottleneck.fly.dev/api/reset \
  -H 'Reset-Token: pick-something-long' \
  -H 'Content-Type: application/json' -d '{"confirm": "reset"}'
```

The header is `Reset-Token` with a hyphen. The server ignores header names with an underscore.

## Writeup and predictions

`WRITEUP.md` is the writeup. `predictions.md` has the guesses I wrote down before filling in any numbers. Both have a page on the
site, which gets the files when it's built, so deploy again after editing them.
