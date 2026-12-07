# Blink

**Read your electricity meter's light with your phone. Find what uses power while you sleep.**

Almost every electronic electricity meter has a small LED marked something like `1000 imp/kWh`. It blinks once
for every fixed slice of energy the home uses. Blink points the phone camera at that LED, counts the blinks and
turns them into live watts for the whole home — no plugs, sensors or accounts. Then it walks you through a
*standby hunt*: switch one thing off, Blink measures how many watts disappeared, name it, repeat. At the end you
see what those always-on loads cost in kWh, money and CO₂ per year.

Try it: **https://blamy11-z.github.io/blink/** (the *demo house* works without a meter).

## How it works

```
P [W] = 3 600 000 / (imp_per_kWh × seconds between blinks)
```

- **Finding the LED.** Frames are shrunk to 160 px wide and turned into red-weighted brightness (meter LEDs are
  red, glare is white). A blink is a short spike: a small, compact spot that is brighter for 1–3 frames than
  anything near it (±2 px) just before and just after. That rejects auto-exposure drift, room lights, and edges
  that move when the hand shakes; hand shake itself is followed by aligning recent frames (global shift search).
  A place is accepted as the meter LED after ≥ 3 spikes at fairly regular intervals spanning ≥ 1.2 s. If two
  lights blink (kWh and kvarh), the app asks you to tap the right one.
- **Reading it.** Once locked, the LED disc is sampled every frame minus the median of a ring around it, and
  blinks are detected with an adaptive threshold. Real LEDs flash for 2–80 ms, so a blink is often a single
  frame or partly missed; intervals close to a whole multiple of the typical one are counted as missed blinks.
  Power uses the span of the last ≤ 10 intervals (frame jitter averages out), restarts when the load clearly
  changes, and shows an upper bound ("below X W and falling") while waiting for a slow blink.
- **The hunt.** A step only uses intervals whose both blinks came *after* you tapped "I switched something off",
  so the mixed interval never pollutes the number. A missed blink (someone walked past) is split back out. Every
  step knows its own precision — one camera frame per blink, and never better than 1.5 % of the whole home — and
  keeps reading more blinks (up to six) while the change is still close to that. Below it, Blink says the change
  is too small to tell instead of making up a number.

Everything runs in the browser. The camera picture never leaves the phone. Works offline once loaded (PWA).

## Accuracy

- Synthetic footage (24/30/60 fps, 10–80 ms pulses, noise, shake, room light switching on, a second LED,
  load changes): within 3 % — see `tests/`.
- Hand-held stress test: 36 generated 45-second clips filmed "like a person would" (`scripts/real_life.py`):
  slow wander of the phone, 8–12 Hz hand tremor, rotation and zoom breathing, re-grip jerks with motion blur,
  auto-exposure drift, LED pulses as short as 5 ms, glints flashing at random spots on the meter, a phone
  screen in the corner, someone walking past, the hallway light switching on, the LED right next to text or a
  barcode, a second blinking light, and clips with no LED at all. All 36 pass: the right light is found, every
  reading shown is within 3 % of the truth, and nothing is locked when there is no LED. Run:
  `bash scripts/stress_gen.sh && npx tsx scripts/stress.ts .scratch/life`.

  What it took: the camera pose is tracked against a key frame (sub-pixel drift no longer piles up into fake
  flashes on edges); a place must flash clearly (edges that flicker with shake only just pass the threshold),
  regularly (at most two missed blinks in a row, at least two direct intervals agreeing, at most one missed per
  two seen) and alone (nothing else flashing right around it); one stray flash on the LED is left out; and
  after locking, a blink that comes far too early is held until the next one shows whether it was a glint.
- Real footage from YouTube (handheld, compressed): a 6400 imp/kWh meter read at 993 W vs. 1020 W counted by hand
  from the frames (−2.6 %). Scripts: `scripts/eval_video.ts`, `scripts/led_trace.py`.

## Limitations

- Needs a meter with a pulse LED you can see (most electronic meters; not the old spinning-disc ones — use tap
  mode there, or with any meter you can watch).
- At very low power the LED blinks rarely (100 W on a 1000 imp/kWh meter = one blink every 36 s), so each hunt
  step takes one to two blinks of waiting.
- Things that cycle on their own (fridge, freezer, heaters) change the reading while you hunt; do it when they
  are quiet, or repeat a step.
- Yearly numbers assume the device sits on standby all year; prices and grid CO₂ are typical national values
  (editable).

## Develop

```bash
npm install
npm run dev          # http://localhost:5173/blink/
npm test             # unit tests (detector, estimator, hunt, totals)
npm run fake         # generate fake camera footage for e2e
npm run e2e          # Playwright: demo house flow + fake-camera meter
npx tsx scripts/eval_video.ts some-meter-video.mp4 1000   # run the real pipeline on a video file
```

Fonts: IBM Plex (OFL). The seven-segment digits are drawn in code (`src/seven.ts`).
