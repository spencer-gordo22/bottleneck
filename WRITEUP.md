# Bottleneck: make or buy, for a dumpling shop

## Summary

A make or buy tool for a small dumpling shop, built on an ontology, with Potter's ideas underneath. By hand, buying frozen beats making until about 207 a day, because you have to pay a folder for a whole shift. With a folding machine, making wins above about 127 a day ($0.42 at 200), if the vendor's speed claim is true. The biggest thing I learned is that paying for a real shift, not just the seconds spent folding, flipped the hand-folding answer. I'm also about 10 cents cheaper than the two San Francisco shops I found, so raising my price adds about $20 a day on top of the $35 the machine saves.

## Why dumplings

Applying the ontology and Potter to drones wouldn't really show I understand them. Applying them to a business I didn't know does, and theres real public data on wages, ingredients and wholesale cases. It's the same questions as Helicon: buy vs make, machine vs people.

## The ontology

Every number is either sourced or my guess, and the site shows which. You can run the shop through it: when a kitchen manager cuts pork, the app checks they're allowed to, checks pork stays at least 40% of the filling, updates the recipe, and logs who, why and what everything cost at that moment. The log can't be edited. Actions are objects too, so what each role can do lives in the ontology, not hidden in the code. The kitchen's steps are links, fold feeds steam feeds serve, and the simulator reads that order from them. Everyone gets their own copy of the shop. Honest limit, roles are a picker not a real login.

## Potter

Fixed costs over volume (ch. 4): making only wins once you sell enough to spread the shift and the machine. Bottlenecks (ch. 6): at 10x, folding to order, hand folding hits 78-98%. The machine fixes folding, steaming becomes the bottleneck, and a second steamer moves it to serving. Fixing one step just moves the problem. Learning curve (ch. 7): folders go from 175 to 252 an hour, but at 200 a day you pay the whole shift anyway, so it doesn't change the cost. It's my weakest one, the 20% rate is borrowed from airplanes.

## What moves the answer

The weight adjustment matters most. Mine is 36.9 g and a frozen one is 18.1 g, so I compare equal food: 127 a day with it, 349 without. Next is the machine operator. I pay them by the minute, and on a 4 hour minimum the break even goes to 215. My $30 a day of extra kitchen cost moves it between 105 and 158. At 200 a day the dumplings cover their own costs but not the shop: covering rent and one front worker takes about 344 a day.

## Trade-offs

- **Generic ontology tables instead of a table per thing.** Most businesses fit without new tables (the three roles are fixed for now), and sources and permissions are just data. The cost is that nothing stops a typo in a property name.
- **A copy of the shop per visitor, in SQLite.** Strangers can't break the demo for each other, but changes disappear on reload and it only works on one server. At scale I'd move to Postgres.
- **Operator paid by the minute, folder paid a full shift.** It matches how a shop would actually staff it, but it's one of the assumptions the machine's win depends on most, so the site shows both.
- **Comparing equal weight, not equal count.** A frozen dumpling is half the size of mine, so per piece frozen looks cheaper than it is.

## Assumptions

Sourced: recipe grams for pork, cabbage and flour, wages, frozen case, ingredient and gas prices, seasoning, setup costs, and the machine's landed price. My guesses, labeled on the site: 200 a day, $30 of kitchen cost, 70% passthrough, the 4 hour shift, prep time, machine upkeep, the learning rate and steamer size. Weakest: the machine's speed is a vendor claim (listings say 1,500 to 4,800 an hour), but frozen only wins under 97 an hour.

## Predictions vs results

I wrote them before any numbers went in ([predictions.md](https://bottleneck.fly.dev/#predictions)). I got the direction right, small shops should buy and busy ones should make. My break even guess of about 100 was too low. And I expected the learning curve to make dumplings cheaper, but at my volume the shift costs the same either way.

## What I got wrong and fixed

I first paid the folder only for the seconds they folded. Humans aren't machines, and fixing that flipped the hand answer. I also added what the machine needs to run (an operator, cleaning and repairs), compared dough with its water instead of dry, and fixed supplier passthrough to pass on dollars, not percentages, which flipped my p5 prediction to wrong.

## Helicon

Alex said the real bottleneck in composites is skilled engineers. In my shop a busy day folding to order is limited by skilled hands. Helicon's version would be the same model with parts, molds, robot cells and cure batches as objects, and decisions like automate vs hire.

## What I left out and what I'd do next

I left out a real login, and defects and rework. Next I'd add yield and rework, since thats where a real factory loses the most, then live price feeds so each decision can be checked against today's prices.

## How I used AI

I designed the system, chose what to include from Potter, wrote the predictions first and picked every assumption. Claude wrote most of the code from my prompts. A git hook runs the full test suite before every commit, and I checked the break even by hand.
