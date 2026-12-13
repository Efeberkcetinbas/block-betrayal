# Block Brawl — bot simulation, before vs after (Party Royale P1)

Same simulator (`tools/simulate.ts`), same seed, 250 bot-only matches per row, bot difficulty normal, sudden death on.
**Before** = commit `e01b483` (2-player Final Showdown only). **After** = Block Brawl (2–10, local + final).
Non-brawl balance values are unchanged; nothing was retuned from these results.

> Bots are not people. Bots spread out and rarely end up stranded together, so these full-match numbers mostly show
> that Block Brawl does not disturb the normal match flow. The brawl rules themselves are checked separately with
> `tools/brawl-sim.ts` ([brawl-sim.md](brawl-sim.md)). 250 matches per row → differences of a few percent are noise.

| Attack mode | Players | Avg match | Avg rounds | Elims / round | Draws | Final Showdown / final brawl | Final draws |
| --- | --- | --- | --- | --- | --- | --- | --- |
| classic | 2 | 1:09 → 1:10 | 5.6 → 5.7 | 0.18 → 0.17 | 0.8% → 0.8% | 1.2% → 2.0% | 0.0% → 0.0% |
| classic | 3 | 1:43 → 1:44 | 8.3 → 8.3 | 0.24 → 0.24 | 0.8% → 2.4% | 2.0% → 5.2% | 0.4% → 0.0% |
| classic | 4 | 2:16 → 2:13 | 10.2 → 10.0 | 0.29 → 0.30 | 4.0% → 6.0% | 5.6% → 2.8% | 0.4% → 0.8% |
| classic | 6 | 3:07 → 3:08 | 13.6 → 13.7 | 0.36 → 0.36 | 2.8% → 3.2% | 6.8% → 5.6% | 0.4% → 0.4% |
| classic | 8 | 3:54 → 3:40 | 16.1 → 15.2 | 0.43 → 0.46 | 5.2% → 3.2% | 9.2% → 4.0% | 0.8% → 0.4% |
| classic | 10 | 4:37 → 4:33 | 18.5 → 18.2 | 0.49 → 0.49 | 7.6% → 4.4% | 4.4% → 6.0% | 0.0% → 0.0% |
| mixed | 2 | 0:51 → 0:48 | 4.1 → 3.9 | 0.25 → 0.26 | 1.2% → 1.6% | 0.4% → 1.6% | 0.0% → 0.0% |
| mixed | 3 | 1:02 → 1:06 | 4.9 → 5.2 | 0.41 → 0.38 | 3.2% → 1.6% | 2.8% → 4.0% | 0.0% → 0.0% |
| mixed | 4 | 1:30 → 1:30 | 6.7 → 6.7 | 0.44 → 0.44 | 1.6% → 1.6% | 2.0% → 2.4% | 0.4% → 0.0% |
| mixed | 6 | 2:18 → 2:15 | 10.0 → 9.7 | 0.50 → 0.51 | 3.2% → 2.0% | 4.0% → 4.0% | 0.8% → 0.4% |
| mixed | 8 | 2:51 → 2:54 | 11.6 → 11.9 | 0.60 → 0.59 | 4.4% → 4.0% | 5.2% → 5.2% | 0.4% → 0.8% |
| mixed | 10 | 3:27 → 3:29 | 13.8 → 14.0 | 0.65 → 0.64 | 4.8% → 4.0% | 3.6% → 4.4% | 0.4% → 0.0% |

## Block Brawl in bot matches (after)

| Attack mode | Players | Matches with a local brawl | Local brawls / match | Matches ending in a final brawl | Avg final size | Max final size | Eliminations decided in brawls | KO: pushed off | KO: weakest | KO: tie-break | KO: server draw | KO: time-out |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| classic | 2 | 0.0% | 0.00 | 2.0% | 2.00 | 2 | 2.0% | 0.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| classic | 3 | 0.8% | 0.01 | 5.2% | 2.00 | 2 | 3.0% | 0.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| classic | 4 | 0.4% | 0.00 | 2.8% | 2.00 | 2 | 0.8% | 0.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| classic | 6 | 1.2% | 0.01 | 5.6% | 2.00 | 2 | 1.3% | 0.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| classic | 8 | 2.0% | 0.02 | 4.0% | 2.10 | 3 | 0.9% | 0.0% | 6.7% | 0.0% | 0.0% | 93.3% |
| classic | 10 | 2.4% | 0.02 | 6.0% | 2.00 | 2 | 0.9% | 0.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| mixed | 2 | 0.0% | 0.00 | 1.6% | 2.00 | 2 | 1.6% | 0.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| mixed | 3 | 0.4% | 0.00 | 4.0% | 2.00 | 2 | 2.2% | 0.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| mixed | 4 | 0.8% | 0.01 | 2.4% | 2.00 | 2 | 1.2% | 0.0% | 11.1% | 0.0% | 0.0% | 88.9% |
| mixed | 6 | 0.4% | 0.00 | 4.0% | 2.00 | 2 | 0.8% | 10.0% | 0.0% | 0.0% | 0.0% | 90.0% |
| mixed | 8 | 0.4% | 0.00 | 5.2% | 2.00 | 2 | 0.7% | 0.0% | 0.0% | 0.0% | 0.0% | 100.0% |
| mixed | 10 | 1.2% | 0.01 | 4.4% | 2.00 | 2 | 0.6% | 0.0% | 0.0% | 0.0% | 0.0% | 100.0% |

## Reading

- Match length, rounds and eliminations per round stay within sampling noise for every player count and mode.
- Bots trigger brawls rarely: final brawls in 1.6–6 % of matches (before: 0.4–9.2 % 2-player showdowns), local brawls
  in 0–2.4 %. Bot final brawls are almost always 2 players; bots press at one fixed rate per difficulty (normal 9/s),
  so most bot brawls end on the clock (`time`). Real players will create more and larger brawls — not measurable here.
- Overall draw rate did not rise (it moved within noise; the final-brawl draw rule is unchanged).
- Elimination distribution: brawl knock-outs are 0.6–3 % of all eliminations in bot matches; everything else is still
  decided by attacks / falls exactly as before.
