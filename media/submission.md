# Blink — Devpost submission (Green Shift Hacks)

**Name:** Blink
**Tagline:** Your meter's blinking light, read by your phone camera — find what eats power on standby.

## Inspiration
Standby and "always-on" devices quietly take 5–10 % of a typical home's electricity — set-top boxes, consoles in
rest mode, soundbars, old chargers. People can't fix what they can't see: plug-in power meters are rare, and the
electricity meter only shows a total that creeps up. But almost every electronic meter already has a sensor
output anyone can see: a small LED marked "1000 imp/kWh" that blinks once per watt-hour. We wanted a phone to
read it.

## What it does
1. Point the phone at the meter's LED. Blink finds the light on its own and shows live watts for the whole home.
2. Start the *standby hunt*: switch one thing off at the wall, tap "I switched something off", and Blink measures
   exactly how many watts disappeared. Name it, repeat.
3. See what you found per year — kWh, money and CO₂ for your country (editable price) — tick what you'll keep
   off, and share the result.

No sensors, no smart plugs, no account. The camera picture never leaves the phone. A **demo house** lets anyone
try the whole flow without a meter, through the same detector. A **tap mode** works with any meter you can watch.

## How we built it
- TypeScript + Vite, no framework, installable PWA (offline). Hosted on GitHub Pages.
- Detector (pure TS, runs the same in the browser and in Node for tests): frames shrunk to 160 px, red-weighted
  brightness, a blink = a compact spot brighter for 1–3 frames than anything within ±2 px before and after.
  Hand shake is followed by global shift alignment. A place becomes "the LED" after ≥ 3 regular blinks; if two
  lights blink (kWh and kvarh) the user taps the right one.
- Power = 3 600 000 / (imp × seconds per blink), over up to 10 intervals; missed blinks (k × typical interval)
  are counted; a load change restarts the window; an upper bound is shown while waiting for slow blinks.
- Hunt steps use only "clean" intervals that start after the switch-off tap.

## Environmental benefit (expected)
- A typical home finds 30–60 W of avoidable standby → **260–525 kWh a year**.
- In Poland (≈ 660 g CO₂/kWh) that's **170–350 kg CO₂ a year per home**; in the EU average roughly 70–150 kg.
- It's measured, not estimated: each device's number comes from the user's own meter, and the result screen
  shows exactly what switching it off saves.

## Challenges
Real meter footage is hard: LEDs flash for 10–80 ms, so at 30 fps a blink is one frame or partly missed;
cameras re-expose all the time; hands shake; shiny screws and text edges flicker. We tested on real meter
videos from YouTube and rebuilt the detector twice — from "brighter than background" to "spike brighter than
anything nearby before and after" plus a regularity check — until it stopped locking onto reflections.

## Accomplishments
- Within 3 % on synthetic footage across frame rates, pulse widths, shake, room-light changes and a second LED.
- 993 W vs 1020 W hand-counted on a real handheld 6400 imp/kWh clip.
- 60+ automated tests, including end-to-end runs with Chrome's fake camera playing generated meter footage.

## What's next
Night mode that logs the base load while you sleep; spotting fridges and freezers by their cycle; a
"standby leaderboard" for schools and dorms.

## Built with
typescript, vite, pwa, getusermedia, canvas, vitest, playwright, opencv (test footage), github-pages

## Limitations
Needs a visible pulse LED (most electronic meters); slow at very low power (one blink every 36 s at 100 W on a
1000 imp/kWh meter); cycling appliances can disturb a hunt step; yearly numbers assume 24/7 standby.
