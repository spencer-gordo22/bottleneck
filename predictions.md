# predictions
written before filling in any numbers. committed: 2026-12-23
the old drone predictions are in git history (commit 3e4bfc9). i switched domains to a dumpling shop, p1-p5 kind of map over from those.

## p1: make vs buy by shop size
- prediction: a small shop should buy frozen, a busy shop should make its own.
- reasoning: making has extra fixed costs (prep, cleanup, freezer space) that only pay off with enough volume. the frozen supplier already has scale since it sells to hundreds of shops, so buying lets a small shop borrow that scale.
- note: originally i predicted the reverse, flipped after working through potters fixed cost logic, before seeing any results.
- potter: economies of scale (ch. 4), input costs (ch. 3)

## p2: buying wrappers instead of making dough
- prediction: saves time for sure and probably money too.
- reasoning: it removes a step so the process starts further along. labor is where the money is, so less time = less cost, even if wrappers cost more than flour.
- potter: removing a step (ch. 5)

## p3: break-even volume
- prediction: around 100 dumplings a day. below that buy, above it make.
- reasoning: the extra cost of making in house is maybe $20-35 a day, and each dumpling you make saves about $0.30 vs buying.
- potter: economies of scale, fixed costs spread over more units (ch. 4)

## p4: the dumpling machine
- prediction: only worth it when the labor it saves over its life is more than its ~$4,000 price, AND folding is the human bottleneck, and the machine doesnt just create a new bottleneck thats hard to fix.
- potter: new processes (ch. 2), economies of scale (ch. 4)

## p5: pork price shock
- prediction: passthrough will be high, so when pork goes up making in house gets more attractive.
- reasoning: if the supplier passes most of it on to you, buying doesnt protect you, so making competes better.
- potter: input costs (ch. 3)

## p6: inventory delay
- prediction: shop holds about 1 week of pork, ordered sunday night, so a pork shock hits the make side about a week later.
- potter: buffers (ch. 1)

## p7: learning curve
- prediction: huge gains at first then it levels off and barely improves over time. not predicting an exact rate since its really hard to measure, so the rate stays an assumption.
- potter: learning curves (ch. 7)

## p8: gas shock
- prediction: basically nothing, gas is a tiny part of the cost per dumpling.
- potter: input costs (ch. 3)

## p9: bigger steamer
- prediction: folding is the bottleneck, so a bigger steamer only helps if you have more people folding, and it could make slow hours worse.
- potter: batching (ch. 4, 9)

## p10: lunch rush bottleneck
- prediction: folding if its done by hand. depends on how many ppl are folding vs steamer size, but a successful shop usually already has enough steamer.
- potter: variability and bottlenecks (ch. 6)

## results (checked after filling in numbers, 2026-12-26)

| # | prediction | result | |
|---|---|---|---|
| p1 | small shop buys, busy shop makes | true by hand (207/day) and by machine (127/day) | right |
| p2 | buying wrappers saves time and money | not tested | — |
| p3 | break-even ~100/day | 127 with the machine, 207 by hand | too low |
| p4 | machine only worth it at high volume | pays off from the first dumpling against hand folding, it replaces a whole shift | wrong |
| p5 | high passthrough makes making more attractive when pork spikes | pork +20% moves the break-even 127 -> 128 by machine and 207 -> 209 by hand. making gets slightly worse, because i pay 100% of the pork increase and the supplier only passes on 70% | wrong |
| p6 | shock hits the make side ~a week later | yes, but i picked the week of inventory myself | right (by design) |
| p7 | big gains at first then it levels off | 175 -> 252/hr by week 16, but it doesn't lower cost at 200/day since the shift is paid either way | shape right, effect wrong |
| p8 | gas shock barely matters | fuel +50% moves the break-even 127 -> 127 by machine and 207 -> 208 by hand, barely matters | right |
| p9 | bigger steamer only helps with more folders | by hand folding is the limit, with the machine the steamer becomes it | partly |
| p10 | folding is the bottleneck by hand | yes, when folding to order and busy (98% for a new folder at 10x) | right |