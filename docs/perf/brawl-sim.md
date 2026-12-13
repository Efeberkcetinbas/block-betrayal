# Block Brawl simulation (shared `Brawl` model, simulated pressers)

`npx tsx tools/brawl-sim.ts --runs 1000` — 1000 brawls per row, virtual time, 200 ms windows, cap 15/s.
Pressers: **mixed** = each fighter a fixed 4–15 presses/s (uniform), **equal** = everyone 9/s; ±1 press noise per window.

> Simulated pressers are not people. These numbers check that the rules terminate in time, that the faster presser
> usually wins and that ties resolve as specified; they say nothing about how it feels.

| Brawl | Pressers | Fighters | Avg length | Max length | Draws | Fastest presser wins | Slowest out first | KO: pushed off | KO: weakest | KO: tie-break | KO: server draw | KO: time-out |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| final | mixed | 2 | 11.9 s | 30.2 s | 0.1% | 96.9% | — | 84.8% | 0.0% | 0.0% | 0.0% | 15.2% |
| final | mixed | 3 | 18.3 s | 30.2 s | 1.0% | 94.8% | 90.1% | 60.8% | 26.1% | 0.9% | 0.3% | 12.0% |
| final | mixed | 4 | 22.2 s | 30.2 s | 0.6% | 92.2% | 88.5% | 49.3% | 36.8% | 1.1% | 0.2% | 12.6% |
| final | mixed | 5 | 25.0 s | 30.2 s | 1.2% | 91.1% | 84.1% | 47.2% | 39.0% | 1.4% | 0.1% | 12.3% |
| final | mixed | 6 | 27.0 s | 30.2 s | 1.9% | 86.5% | 81.8% | 43.7% | 43.3% | 1.0% | 0.1% | 11.9% |
| final | mixed | 8 | 28.5 s | 30.2 s | 2.1% | 79.6% | 73.6% | 32.6% | 56.1% | 1.0% | 0.1% | 10.2% |
| final | mixed | 10 | 29.3 s | 30.2 s | 3.4% | 73.1% | 66.4% | 29.5% | 60.3% | 1.1% | 0.2% | 8.9% |
| final | equal | 2 | 29.7 s | 30.2 s | 2.5% | — | — | 7.0% | 0.0% | 0.0% | 0.0% | 93.0% |
| final | equal | 3 | 30.0 s | 30.2 s | 3.9% | — | — | 2.3% | 44.9% | 5.3% | 0.8% | 46.7% |
| final | equal | 4 | 30.1 s | 30.2 s | 3.6% | — | — | 0.8% | 61.9% | 5.1% | 0.5% | 31.7% |
| final | equal | 5 | 30.2 s | 30.2 s | 4.4% | — | — | 0.3% | 71.1% | 4.0% | 0.7% | 23.9% |
| final | equal | 6 | 30.2 s | 30.2 s | 4.4% | — | — | 0.1% | 75.8% | 4.1% | 0.8% | 19.2% |
| final | equal | 8 | 30.2 s | 30.2 s | 5.7% | — | — | 0.0% | 81.4% | 4.1% | 0.9% | 13.6% |
| final | equal | 10 | 30.2 s | 30.2 s | 5.1% | — | — | 0.0% | 84.5% | 4.0% | 0.9% | 10.6% |
| local | mixed | 2 | 7.1 s | 11.8 s | 0.0% | 95.4% | — | 64.2% | 0.0% | 0.0% | 0.1% | 35.7% |
| local | mixed | 3 | 10.3 s | 12.4 s | 0.0% | 91.8% | 91.2% | 37.4% | 24.9% | 1.1% | 0.2% | 36.4% |
| local | mixed | 4 | 11.2 s | 13.0 s | 0.0% | 88.0% | 84.4% | 21.6% | 47.5% | 1.5% | 0.3% | 29.2% |
| local | mixed | 5 | 11.9 s | 13.6 s | 0.0% | 85.8% | 79.6% | 13.0% | 61.7% | 2.0% | 0.3% | 23.0% |
| local | mixed | 6 | 12.8 s | 14.4 s | 0.0% | 79.3% | 77.2% | 11.1% | 67.2% | 2.2% | 0.4% | 19.2% |
| local | mixed | 8 | 14.0 s | 15.6 s | 0.0% | 76.2% | 70.4% | 10.8% | 72.4% | 2.3% | 0.4% | 14.1% |
| local | mixed | 10 | 15.2 s | 16.8 s | 0.0% | 68.8% | 65.4% | 15.4% | 71.2% | 2.0% | 0.3% | 11.1% |
| local | equal | 2 | 10.3 s | 11.8 s | 0.0% | — | — | 0.3% | 0.0% | 0.0% | 0.7% | 99.0% |
| local | equal | 3 | 10.8 s | 12.4 s | 0.0% | — | — | 0.0% | 43.0% | 6.0% | 1.1% | 50.0% |
| local | equal | 4 | 11.4 s | 13.0 s | 0.0% | — | — | 0.0% | 60.0% | 5.7% | 1.1% | 33.3% |
| local | equal | 5 | 12.0 s | 13.6 s | 0.0% | — | — | 0.0% | 67.2% | 6.7% | 1.1% | 25.0% |
| local | equal | 6 | 12.8 s | 14.4 s | 0.0% | — | — | 0.0% | 72.4% | 6.2% | 1.4% | 20.0% |
| local | equal | 8 | 14.0 s | 15.6 s | 0.0% | — | — | 0.0% | 78.4% | 6.3% | 1.0% | 14.3% |
| local | equal | 10 | 15.2 s | 16.8 s | 0.0% | — | — | 0.0% | 81.2% | 5.7% | 1.0% | 12.0% |
