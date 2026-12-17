# Brewed to Perfection: A Sleepy Owl Barista's First Latte Art

[![make.fun](https://make.fun/badge/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db.svg)](https://make.fun/bounty/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db)
[![rank](https://make.fun/badge/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db/Xyzar29/makefun-owl-barista-morn17/rank.svg)](https://make.fun/bounty/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db/leaderboard)
[![reward](https://make.fun/badge/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db/Xyzar29/makefun-owl-barista-morn17/reward.svg)](https://make.fun/bounty/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db)

A tiny, sleepy owl barista — one eye half-shut, feathers ruffled, "Zzz"
still drifting — carefully pours steamed milk from a steel pitcher into an
oversized ceramic mug at dawn, revealing a hilariously crooked latte-art
heart: one fat lobe, one shy lobe, tail curling sideways. The chalkboard
behind her proudly announces "1ST LATTE!".

The whole picture is drawn procedurally by `main.ts`: a small supersampling
rasteriser (scanline polygons, rotated ellipses, flattened beziers,
round-capped strokes) plus a hand-rolled PNG encoder, using only the Node
standard library. No dependencies, no network, fully deterministic — every
run produces byte-identical output.

## Run

```sh
node main.ts
```

Writes a 1024×1024 PNG to `$MAKEFUN_OUTPUT_DIR/entry.png`
(default `/output/entry.png`).
