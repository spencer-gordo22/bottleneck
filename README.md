# bottleneck

A make or buy tool for a small dumpling shop: should you make your own dumplings or buy them frozen?

- Live site: https://bottleneck.fly.dev
- [WRITEUP.md](WRITEUP.md): what I built, what I found and what I got wrong
- [predictions.md](predictions.md): what I guessed before filling in any numbers, and how it turned out

## The finding

- By hand, buying frozen beats making until about 230 a day, because you have to pay a folder for a whole shift.
- With a folding machine, making wins above about 100 a day, if the vendor's speed claim is actually true.

## How it works

- The shop is stored as objects (pork, the recipe, the fold station) and the links between them.
- Actions, like changing the recipe, are checked against your role and logged with a reason. Roles are a demo picker, not a login.
- The models read their numbers from those objects, so a decision changes the results.
- Ingredient and gas prices come from saved FRED data. Every other input is in `data/assumptions.json` with its source, or marked as a guess.
- The cost model, price shocks and kitchen simulator are built on ideas from Brian Potter's *The Origins of Efficiency*.

## Run it

```sh
python3 -m venv .venv && .venv/bin/pip install -r backend/requirements.txt
(cd frontend && npm install && npm run build)
.venv/bin/flask --app backend/app run
```

Then open http://127.0.0.1:5000. To run the tests:

```sh
.venv/bin/python -m pytest backend/tests
(cd frontend && npm test)
```

## Reset

This wipes the decision log. It's off until you set a token:

```sh
fly secrets set RESET_TOKEN=pick-something-long
curl -X POST https://bottleneck.fly.dev/api/reset -H 'Reset-Token: pick-something-long' -H 'Content-Type: application/json' -d '{"confirm": "reset"}'
```
