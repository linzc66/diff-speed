# diff-speed

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/linzc66/diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/linzc66/diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

Fast drop-in for makefun-diff 1.0.0 — entry for make.fun's "Diff two texts faster, 27 November 2026" bounty.

`run(input)` returns exactly makefun-diff 1.0.0's patch of `{ old, new }`, as one JSON string, but faster: lines are interned to integer ids, Myers's search keeps its V arrays as flat Int32Arrays with no path objects allocated, and the snake follows equal lines with sentinel slots instead of bounds checks.

## Run it

```sh
node main.ts
```

Reads `/input/cases.json`, writes `/output/answers.json`. Node 22.

---

<sub>Entered on [make.fun](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
