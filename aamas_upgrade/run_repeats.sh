#!/usr/bin/env bash
# Repeat the arms race: 4 more seeds on the original 5x5 grid (small_s0 is the first run, copied in),
# then 3 seeds on the 8x8 grid that reaches 40 %. Runs one after another, about 2 hours in all.
# Each run is skipped if its file already exists, so an interrupted batch can be restarted.
set -u
cd "$(dirname "$0")/.."
OUT=aamas_upgrade/results/repeats
mkdir -p "$OUT" aamas_upgrade/results/logs
[ -f "$OUT/small_s0.json" ] || cp aamas_upgrade/results/arms_race.json "$OUT/small_s0.json"

for k in 1 2 3 4; do
  f="$OUT/small_s$k.json"
  [ -f "$f" ] || python aamas_upgrade/run_arms_race.py --rounds 6 --pulls 250 --heldout 60 \
      --grid small --seed-shift $((k * 100000)) --out "$f" > "aamas_upgrade/results/logs/small_s$k.log" 2>&1
done
for k in 0 1 2; do
  f="$OUT/wide_s$k.json"
  [ -f "$f" ] || python aamas_upgrade/run_arms_race.py --rounds 6 --pulls 400 --heldout 60 \
      --grid wide --seed-shift $((500000 + k * 100000)) --out "$f" > "aamas_upgrade/results/logs/wide_s$k.log" 2>&1
done
python aamas_upgrade/aggregate_repeats.py > aamas_upgrade/results/logs/aggregate.log 2>&1
echo done > aamas_upgrade/results/logs/repeats_done.txt
