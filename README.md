# bottleneck

A make or buy tool for a small dumpling shop: should you make your own dumplings or buy them frozen?

- Live site: https://bottleneck.fly.dev
- [WRITEUP.md](WRITEUP.md): what I built, what I found and what I got wrong
- [predictions.md](predictions.md): what I guessed before filling in any numbers, and how it turned out

## The finding

Best plan at 200 dumplings a day and a $1.10 menu price: make with a machine. $0.42 a dumpling, 62% margin, $136 a day before shop rent and front staff.

- Buying frozen costs $0.59 a dumpling and folding by hand $0.61.
- The machine beats buying above about 127 a day at the vendor's claimed 4,800 dumplings an hour. At 200 a day it still wins down to about 97 an hour. By hand it takes about 207 a day.

## How it works

- The shop is stored as objects (pork, the recipe, the fold station) and the links between them.
- Actions, like changing the recipe, are checked against your role and logged with a reason. Roles are a demo picker, not a login.
- Every visitor gets their own copy of the shop, so your changes only affect you. Reload or press Start over for a fresh one. Copies live in the server's temp folder until they go unused for an hour or the server stops.
- The models read their numbers from those objects, so a decision changes the results.
- The optimizer (`backend/optimize.py`, `/api/optimize`) picks the cheapest of buying, folding by hand, folding by machine and splitting the folding between them, at your volume and price shocks.
- Pork, flour and gas prices, and how the cabbage price moves, come from saved FRED data. Every other input is in `data/assumptions.json` with its source, or marked as my choice.
- Menu prices at other California places (`data/competitors.json`, `/api/competitors`) show where ours sits. The median counts only dumplings like the ones this shop sells, not soup dumplings.
- The cost model, price shocks and kitchen simulator are built on ideas from Brian Potter's *The Origins of Efficiency*.

## Run it

```sh
python3 -m venv .venv && .venv/bin/pip install -r backend/requirements-dev.txt
(cd frontend && npm install && npm run build)
.venv/bin/flask --app backend/app run
```

Then open http://127.0.0.1:5000. To run the tests:

```sh
.venv/bin/python -m pytest backend/tests
(cd frontend && npm test)
```

To run them before every commit and push: `git config core.hooksPath .githooks`

## Calling the API

Send any 32 random hex characters as `X-Session` to keep the same copy between calls. Without it, each call gets a fresh one.

```sh
curl https://bottleneck.fly.dev/api/summary -H "X-Session: $(openssl rand -hex 16)"
```

## Reset

This rebuilds the original shop that new visitors start from, like a restart does. It's off until you set a token:

```sh
fly secrets set RESET_TOKEN=pick-something-long
curl -X POST https://bottleneck.fly.dev/api/reset -H 'Reset-Token: pick-something-long' -H 'Content-Type: application/json' -d '{"confirm": "reset"}'
```
