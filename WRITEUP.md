# Bottleneck: make or buy, for a dumpling shop

## Summary

A make or buy tool for a small dumpling shop, built on an ontology, with Potter's ideas underneath. By hand, buying frozen beats making until about 226 a day, because you have to pay a folder for a whole shift. With a folding machine, making wins above about 124 a day ($0.44 at 200), if the vendor's speed claim is true. The biggest thing I learned is that paying for a real shift, not just the seconds spent folding, flipped the hand-folding answer. I price at the median of six LA-area shops, $1.51, and switching from buying to the machine saves about $31 a day.

At 200 a day I'd buy frozen unless the machine operator is someone already on shift; if so, the machine. Either way the shop needs about 264 a day to cover rent and a front worker, so volume is the real problem.

## Why dumplings

Applying the ontology and Potter to drones wouldn't really show I understand them. Applying them to a business I didn't know does, and theres real public data on wages, ingredients and wholesale cases. It's the same questions as Helicon: buy vs make, machine vs people.

## The ontology

Every number is either sourced or my guess, and the site shows which. You can run the shop through it: when a kitchen manager cuts pork, the app checks they're allowed to, checks pork stays at least 35% of the filling, updates the recipe, and logs who, why and what everything cost at that moment. The log can't be edited. Actions are objects too, so what each role can do lives in the ontology, not hidden in the code. The pork rule is stored there too and the owner can change it, other checks are still Python. The kitchen's steps are links, fold feeds steam feeds serve, and the simulator reads that order from them. Everyone gets their own copy of the shop. Honest limit, roles are a picker not a real login.

## Potter

Fixed costs over volume (ch. 4): making only wins once you sell enough to spread the shift and the machine. Bottlenecks: at 10x, folding to order, hand folding hits 78-98%. The machine fixes folding, steaming becomes the bottleneck, and a second steamer moves it to serving. Fixing one step just moves the problem. Learning curve (ch. 7): folders go from 175 to 252 an hour, but at 200 a day you pay the whole shift anyway, so it doesn't change the cost. The 20% rate is borrowed from airplanes.

## What moves the answer

The weight adjustment matters most. Mine is 36.9 g and a frozen one is 18.1 g, so I compare equal food: 124 a day with it, 473 without. Next is the machine operator. I pay them by the minute, and on a 4 hour minimum the break even goes to 234. My $30 a day of extra kitchen cost moves it between 100 and 161 ($20 to $45 a day).

Reality check: most small dumpling shops fold by hand, and it's part of what they sell. My model doesn't price quality or 'handmade.'

## Trade-offs

- **Generic ontology tables instead of a table per thing.** Most businesses fit without new tables, and sources and permissions are just data. The cost is that nothing stops a typo in a property name.
- **A copy of the shop per visitor, in SQLite.** Strangers can't break the demo for each other, but changes disappear on reload and it only works on one server. At scale I'd move to Postgres.
- **Operator paid by the minute, folder paid a full shift.** It matches how a shop would actually staff it. The site shows both and the headline shows this caveat at the top.
- **Comparing equal weight, not equal count.** A frozen dumpling is half the size of mine, so per piece frozen looks cheaper than it is.
- **The simulator folds ahead by default.** It assumes the stock is exactly what gets ordered, so it can't show stockouts or spoilage. Orders it doesn't serve were still in the kitchen at closing.

## Assumptions

Sourced: recipe grams for pork, cabbage and flour, wages, frozen case, ingredient and gas prices, seasoning, setup costs, and the machine's landed price. My guesses, labeled on the site: 200 a day, $30 of kitchen cost, 70% passthrough, the 4 hour shift, prep cleanup, machine upkeep, the learning rate and steamer size. Weakest: operator pay. By the minute or on a 4 hour minimum moves the machine's break even from 124 to 234 and flips the answer at 200. The machine's speed is a vendor claim, but even the slowest listing (1,500 an hour) beats the 121 an hour where frozen wins.

## Predictions vs results

I wrote them before any numbers went in ([predictions.md](https://bottleneck.fly.dev/#predictions)). I got the direction right, small shops should buy and busy ones should make. My break even guess of about 100 was too low.

## What I got wrong and fixed

I first paid the folder only for the seconds they folded. Humans aren't machines, and fixing that flipped the hand answer. I also added what the machine needs to run (an operator, cleaning and repairs), compared dough with its water instead of dry, and fixed supplier passthrough to pass on dollars, not percentages, which flipped my p5 prediction to wrong.

## Helicon

Alex said the real bottleneck in composites is skilled engineers. In my shop a busy day folding to order is limited by skilled hands. Helicon's version would be the same model with parts, molds, robot cells and cure batches as objects, and decisions like automate vs hire.

## What I left out and what I'd do next

I left out a real login, and rework, and rolling wrappers by hand isn't timed. There's a bad dumplings % input, by hand and by machine, but it defaults to 0. Next I'd add yield and rework, since thats where a real factory loses the most.

## How I used AI

I designed the system, chose what to include from Potter, wrote the predictions first and picked every assumption. Claude wrote most of the code from my prompts. I run the full test suite with a git hook before every commit, and I checked the break even by hand.
