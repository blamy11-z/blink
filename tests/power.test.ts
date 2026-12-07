import { describe, expect, it } from 'vitest';
import { PowerEstimator, wattsFromInterval } from '../src/core/power';

/** Pulse times for a steady load, starting at t0. */
function pulses(watts: number, imp: number, n: number, t0 = 0): number[] {
  const dt = 3_600_000 / (imp * watts);
  return Array.from({ length: n }, (_, i) => t0 + i * dt);
}

describe('wattsFromInterval', () => {
  it('1000 imp/kWh and 3.6 s between blinks is 1000 W', () => {
    expect(wattsFromInterval(3.6, 1000)).toBeCloseTo(1000, 6);
  });
  it('10000 imp/kWh and 1 s is 360 W', () => {
    expect(wattsFromInterval(1, 10000)).toBeCloseTo(360, 6);
  });
});

describe('PowerEstimator', () => {
  it('has no estimate before two pulses', () => {
    const p = new PowerEstimator(1000);
    expect(p.watts()).toBeNull();
    p.addPulse(0);
    expect(p.watts()).toBeNull();
  });

  it('steady 400 W gives 400 W', () => {
    const p = new PowerEstimator(1000);
    for (const t of pulses(400, 1000, 8)) p.addPulse(t);
    expect(p.watts()!).toBeCloseTo(400, 1);
  });

  it('averages out one-frame timing jitter', () => {
    const p = new PowerEstimator(1000);
    const frame = 1 / 30;
    pulses(400, 1000, 11).forEach((t, i) => p.addPulse(t + (i % 2 ? frame : 0)));
    expect(Math.abs(p.watts()! - 400)).toBeLessThan(400 * 0.01);
  });

  it('a missed pulse does not halve the reading', () => {
    const p = new PowerEstimator(1000);
    const ts = pulses(400, 1000, 9);
    ts.splice(5, 1);
    for (const t of ts) p.addPulse(t);
    expect(p.watts()!).toBeCloseTo(400, 0);
  });

  it('re-converges after a load change within two intervals', () => {
    const p = new PowerEstimator(1000);
    const a = pulses(400, 1000, 8);
    for (const t of a) p.addPulse(t);
    const last = a[a.length - 1];
    const b = pulses(250, 1000, 4, last).slice(1);
    for (const t of b.slice(0, 2)) p.addPulse(t);
    expect(Math.abs(p.watts()! - 250)).toBeLessThan(250 * 0.02);
  });

  it('upper bound while waiting: 60 s with no blink is at most 60 W', () => {
    const p = new PowerEstimator(1000);
    p.addPulse(0);
    p.addPulse(9); // 400 W
    expect(p.upperBound(9 + 60)).toBeCloseTo(60, 6);
    // Bound only applies once it is lower than the current estimate's interval.
    expect(p.upperBound(9 + 5)).toBeNull();
  });

  it('predicts the next blink', () => {
    const p = new PowerEstimator(1000);
    for (const t of pulses(400, 1000, 4)) p.addPulse(t); // dt = 9 s
    expect(p.nextPulseEta(27 + 4)).toBeCloseTo(5, 6);
  });

  it('lists pulses after a moment', () => {
    const p = new PowerEstimator(1000);
    for (const t of [0, 9, 18, 27]) p.addPulse(t);
    expect(p.pulsesSince(10)).toEqual([18, 27]);
  });

  it('reset clears everything', () => {
    const p = new PowerEstimator(1000);
    for (const t of [0, 9, 18]) p.addPulse(t);
    p.reset();
    expect(p.watts()).toBeNull();
  });
});

describe('PowerEstimator follows the hunt', () => {
  it('restartAt: after the tap, only clean intervals count', () => {
    const p = new PowerEstimator(10000);
    // 151 W: 2.384 s per blink. At t=20 the set-top box goes off: 134 W, 2.687 s.
    const before = 3_600_000 / (10000 * 151);
    const after = 3_600_000 / (10000 * 134);
    const ts: number[] = [];
    let t = 0;
    while (t < 20) ts.push((t += before));
    for (const x of ts) p.addPulse(x);
    p.restartAt(ts[ts.length - 1] + 0.3);
    let u = ts[ts.length - 1] + after * 1.3; // mixed interval
    p.addPulse(u);
    expect(p.watts()).toBeNull();
    p.addPulse((u += after));
    expect(p.watts()!).toBeCloseTo(134, 0);
  });

  it('a 10 % change is picked up within two intervals on its own', () => {
    const p = new PowerEstimator(10000);
    const ts = pulses(151, 10000, 10);
    for (const t of ts) p.addPulse(t);
    const next = pulses(134, 10000, 3, ts[ts.length - 1]).slice(1);
    for (const t of next) p.addPulse(t);
    expect(Math.abs(p.watts()! - 134)).toBeLessThan(134 * 0.02);
  });
});
