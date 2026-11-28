# diff-speed

Fast drop-in for makefun-diff 1.0.0 — entry for make.fun's "Diff two texts faster, 27 November 2026" bounty.

`run(input)` returns exactly makefun-diff 1.0.0's patch of `{ old, new }`, as one JSON string, but faster: lines are interned to integer ids, Myers's search keeps its V arrays as flat Int32Arrays with no path objects allocated, and the snake follows equal lines with sentinel slots instead of bounds checks.

## Run it

```sh
node main.ts
```

Reads `/input/cases.json`, writes `/output/answers.json`. Node 22.
