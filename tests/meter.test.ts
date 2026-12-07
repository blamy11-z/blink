import { describe, expect, it } from 'vitest';
import { Meter } from '../src/core/meter';
import { LedFinder, regular, sampleRoi, steady as steadyTimes } from '../src/core/roi';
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

describe('telling a meter LED from look-alikes', () => {
  const dt = 1 / 30;
  it('steady ticking passes, with up to one missed blink per two seen', () => {
    expect(regular([0, 6, 12, 18], dt)).toBe(true);
    expect(regular([0, 6, 18, 24, 30], dt)).toBe(true);
  });
  it('short random-ish intervals do not explain a long gap as many missed blinks', () => {
    // 0.1 s, 0.13 s, then 2.4 s: once passed as "18 missed blinks".
    expect(regular([0, 0.1, 0.23, 2.63], dt)).toBe(false);
    // Two direct intervals of 1.2 s and a 3.6 s gap: two missed out of two seen is too many.
    expect(regular([0.37, 3.97, 5.13, 6.37], dt)).toBe(false);
  });
  it('one stray flash on the LED is left out', () => {
    const times = [0.37, 6.37, 10.53, 12.37, 18.37];
    expect(steadyTimes(times, dt)).toEqual([0.37, 6.37, 12.37, 18.37]);
  });
});

describe('Meter drops a glint on the locked LED', () => {
  it('an early extra blink that the next one proves wrong is not counted', () => {
    const m = new Meter(160, 120, 1000);
    m.lock({ x: 50, y: 50, r: 3, times: [0, 3, 6, 9, 12] });
    const take = (t: number) => (m as unknown as { take(t: number): void }).take(t);
    take(13.1); // glint
    take(15); // back on the 3 s rhythm
    expect(m.blinks).toEqual([0, 3, 6, 9, 12, 15]);
    expect(Math.round(m.power.watts()!)).toBe(1200);
  });
  it('a real jump in power is kept', () => {
    const m = new Meter(160, 120, 1000);
    m.lock({ x: 50, y: 50, r: 3, times: [0, 3, 6, 9, 12] });
    const take = (t: number) => (m as unknown as { take(t: number): void }).take(t);
    take(13.5); // kettle on: exactly double, every 1.5 s now (looks like a glint at first)
    take(15);
    take(16.5);
    take(18);
    take(19.5);
    expect(m.blinks.slice(-4)).toEqual([15, 16.5, 18, 19.5]);
  });
});
