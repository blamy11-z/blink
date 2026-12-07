#!/usr/bin/env bash
# Generate the 36 hand-held stress clips (45 s each) into .scratch/life, 6 at a time (~15 min).
# Then: npx tsx scripts/stress.ts .scratch/life
set -e
D=${1:-.scratch/life}
mkdir -p "$D"
gen() { name=$1; shift; python -I scripts/real_life.py "$D/$name.mp4" --seconds 45 "$@" > "$D/$name.json.tmp" && python -I - "$D/$name.json.tmp" "$@" <<'PY'
import json, sys
m = json.load(open(sys.argv[1])); args = sys.argv[2:]
m['imp'] = float(args[args.index('--imp') + 1]) if '--imp' in args else 1000
json.dump(m, open(sys.argv[1].replace('.tmp', ''), 'w'))
PY
rm "$D/$name.json.tmp"; }
export -f gen; export D
cat <<'LIST' | xargs -P 6 -L 1 bash -c 'gen "$@"' _
a1-600w-still --watts 600 --shake none
a2-600w-mild --watts 600 --shake mild
a3-600w-normal --watts 600 --shake normal
a4-600w-heavy --watts 600 --shake heavy
a5-600w-heavy-seed2 --watts 600 --shake heavy --seed 2
b1-600w-glints --watts 600 --glints
b2-600w-screen --watts 600 --screen
b3-600w-shadow --watts 600 --shadow
b4-600w-roomlight --watts 600 --room-light
b5-600w-everything --watts 600 --shake heavy --glints --screen --shadow --room-light
c1-2500w-10ms --watts 2500 --pulse-ms 10 --glints --screen
c2-150w-10000imp --watts 150 --imp 10000 --glints --shadow
c3-300w-3200imp-heavy --watts 300 --imp 3200 --shake heavy --glints
c4-1200w-5ms --watts 1200 --pulse-ms 5 --shake normal
d1-noled-glints --watts 600 --no-led --glints --shake heavy
d2-noled-everything --watts 600 --no-led --glints --screen --shadow --room-light --shake heavy
e1-seed3-everything --watts 800 --shake heavy --glints --screen --shadow --seed 3
e2-seed4-everything --watts 400 --shake heavy --glints --screen --shadow --room-light --seed 4
e3-led-by-text --watts 600 --shake normal --glints --led 450,265 --seed 5
e4-led-by-text-heavy --watts 600 --shake heavy --led 450,265 --seed 6
e5-led-by-barcode --watts 600 --shake normal --led 470,440 --seed 7
e6-led-by-barcode-heavy --watts 600 --shake heavy --glints --led 470,440 --seed 8
e7-two-lights --watts 600 --shake normal --other-led 1 --seed 9
e8-90w-3200 --watts 90 --imp 3200 --shake normal --glints --shadow --seed 10
f1-noled-seed5 --watts 600 --no-led --shake heavy --glints --screen --shadow --room-light --seed 5
f2-noled-seed6 --watts 600 --no-led --shake heavy --glints --screen --seed 6
g1-1500w-heavy-all --watts 1500 --shake heavy --glints --screen --shadow --room-light --seed 11
g2-250w-normal-all --watts 250 --shake normal --glints --screen --shadow --seed 12
g3-700w-text-heavy-glints --watts 700 --shake heavy --glints --led 450,265 --seed 13
g4-500w-barcode-all --watts 500 --shake heavy --glints --screen --shadow --led 470,440 --seed 14
g5-200w-10000-heavy --watts 200 --imp 10000 --shake heavy --glints --room-light --seed 15
g6-900w-8ms-heavy --watts 900 --pulse-ms 8 --shake heavy --glints --seed 16
g7-two-lights-heavy --watts 600 --shake heavy --other-led 1.5 --glints --seed 17
h1-noled-heavy --watts 600 --no-led --shake heavy --glints --screen --shadow --room-light --seed 18
h2-noled-normal --watts 600 --no-led --shake normal --glints --shadow --seed 19
h3-noled-mild-screen --watts 600 --no-led --shake mild --screen --room-light --seed 20
LIST
