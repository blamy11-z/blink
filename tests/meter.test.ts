import { describe, expect, it } from 'vitest';
import { Meter } from '../src/core/meter';
import { LedFinder, sampleRoi } from '../src/core/roi';
import { frames, schedule, type Scene, steady } from './synth';

const W = 160;
const H = 120;

function play(sc: Scene, meter = new Meter(sc.w, sc.h, 1000), onFrame?: (m: Meter, t: number) => void) {
  for (const f of frames(sc)) {
    meter.frame(f.gray, f.t);
    onFrame?.(meter, f.t);
  }
  return meter;
}

describe('LedFinder', () => {
  it('finds one blinking LED', () => {
    const f = new LedFinder(W, H);
    for (const fr of frames({ w: W, h: H, fps: 30, seconds: 6, leds: [{ x: 120, y: 80, pulses: steady(2000, 1000, 6) }] }))
      f.push(fr.gray, fr.t);
    const c = f.candidates(2);
    expect(c.length).toBe(1);
    expect(Math.hypot(c[0].x - 120, c[0].y - 80)).toBeLessThan(2);
  });

  it('a steady lamp is not an LED', () => {
    const f = new LedFinder(W, H);
    for (const fr of frames({ w: W, h: H, fps: 30, seconds: 5, leds: [], lamp: { x: 40, y: 90 } })) f.push(fr.gray, fr.t);
    expect(f.candidates(2)).toEqual([]);
  });

  it('a shaky hand alone makes no LED', () => {
    const f = new LedFinder(W, H);
    for (const fr of frames({ w: W, h: H, fps: 30, seconds: 8, leds: [], shake: 2, noise: 3 })) f.push(fr.gray, fr.t);
    expect(f.candidates(3)).toEqual([]);
  });

  it('still finds the LED with a shaky hand', () => {
    const f = new LedFinder(W, H);
    for (const fr of frames({ w: W, h: H, fps: 30, seconds: 8, shake: 2, leds: [{ x: 120, y: 80, pulses: steady(1500, 1000, 8) }] }))
      f.push(fr.gray, fr.t);
    const c = f.candidates(3);
    expect(c.length).toBeGreaterThanOrEqual(1);
    expect(Math.hypot(c[0].x - 120, c[0].y - 80)).toBeLessThan(4);
  });

  it('ring subtraction: room light does not change the reading', () => {
    const sc: Scene = { w: W, h: H, fps: 30, seconds: 1, leds: [], noise: 0 };
    const a = frames(sc).next().value!.gray;
    const b = frames({ ...sc, roomLight: [0, 40] }).next().value!.gray;
    const roi = { x: 120, y: 80, r: 3 };
    expect(Math.abs(sampleRoi(a, W, H, roi) - sampleRoi(b, W, H, roi))).toBeLessThan(2);
  });
});

describe('Meter', () => {
  it('locks on its own and reads 1200 W within 3 %', () => {
    const m = play({ w: W, h: H, fps: 30, seconds: 30, jitter: 0.2, leds: [{ x: 110, y: 85, pulses: steady(1200, 1000, 30) }] });
    expect(m.state).toBe('locked');
    expect(Math.abs(m.power.watts()! - 1200)).toBeLessThan(36);
  });

  it('reads short 10 ms blinks partly caught by the exposure', () => {
    const m = play({
      w: W, h: H, fps: 30, seconds: 40, exposure: 1 / 30,
      leds: [{ x: 50, y: 95, width: 0.01, pulses: steady(900, 1000, 40) }],
    });
    expect(Math.abs(m.power.watts()! - 900)).toBeLessThan(27);
  });

  it('reads with an LED that glows dimly between blinks', () => {
    const m = play({ w: W, h: H, fps: 25, seconds: 40, leds: [{ x: 70, y: 100, idle: 90, amp: 120, pulses: steady(700, 1000, 40) }] });
    expect(Math.abs(m.power.watts()! - 700)).toBeLessThan(21);
  });

  it('asks which one when the meter has two blinking LEDs', () => {
    const m = play({
      w: W, h: H, fps: 30, seconds: 20,
      leds: [
        { x: 40, y: 95, pulses: steady(1500, 1000, 20) },
        { x: 120, y: 95, pulses: steady(600, 1000, 20, 0.8) },
      ],
    });
    expect(m.state).toBe('choose');
    expect(m.leds().length).toBe(2);
    const [a] = m.leds().filter((c) => c.x > 100);
    m.lock(a);
    expect(m.state).toBe('locked');
  });

  it('tap to pick works before any blink was seen', () => {
    const m = new Meter(W, H, 1000);
    const sc: Scene = { w: W, h: H, fps: 30, seconds: 30, leds: [{ x: 90, y: 100, pulses: steady(800, 1000, 30, 3) }] };
    let tapped = false;
    play(sc, m, (mm, t) => {
      if (!tapped && t > 0.5) {
        mm.lockAt(91, 99);
        tapped = true;
      }
    });
    expect(Math.abs(m.power.watts()! - 800)).toBeLessThan(24);
  });

  it('follows a load change: 1500 W → 600 W', () => {
    const pulses = schedule([[1500, 20], [600, 50]], 1000);
    const m = play({ w: W, h: H, fps: 30, seconds: 50, leds: [{ x: 110, y: 85, pulses }] });
    expect(Math.abs(m.power.watts()! - 600)).toBeLessThan(18);
  });

  it('room light switching on does not add blinks', () => {
    const pulses = steady(1000, 1000, 30);
    const m = play({ w: W, h: H, fps: 30, seconds: 30, roomLight: [15.02, 45], leds: [{ x: 110, y: 85, pulses }] });
    expect(Math.abs(m.power.watts()! - 1000)).toBeLessThan(30);
  });
});
