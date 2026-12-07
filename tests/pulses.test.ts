import { describe, expect, it } from 'vitest';
import { PulseDetector } from '../src/core/pulses';

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647) - 0.5;
}

/** Signal of blinks `width` frames long, Gaussian-ish noise. Returns detected blink times. */
function run(opts: {
  fps: number;
  every: number;
  widthFrames: number;
  seconds?: number;
  noise?: number;
  amp?: number;
  jitter?: number;
  extra?: (t: number) => number;
}) {
  const d = new PulseDetector();
  const r = rng(7);
  const found: number[] = [];
  const truth: number[] = [];
  const n = Math.round((opts.seconds ?? 30) * opts.fps);
  let next = opts.every > 1e6 ? Infinity : 0.5;
  let onUntil = -1;
  for (let i = 0; i < n; i++) {
    const t = (i + (opts.jitter ?? 0) * r()) / opts.fps;
    if (i / opts.fps >= next) {
      truth.push(t);
      onUntil = i + opts.widthFrames;
      next += opts.every;
    }
    const on = i < onUntil;
    const noise = (opts.noise ?? 3) * (r() + r() + r()) * 2;
    const v = 20 + (on ? (opts.amp ?? 60) : 0) + noise + (opts.extra?.(t) ?? 0);
    const got = d.push(t, v);
    if (got !== null) found.push(got);
  }
  return { found, truth };
}

describe('PulseDetector', () => {
  for (const fps of [24, 30, 60]) {
    for (const widthFrames of [1, 2, 3]) {
      it(`finds every blink at ${fps} fps, ${widthFrames}-frame blinks`, () => {
        const { found, truth } = run({ fps, every: 1.3, widthFrames, jitter: 0.3 });
        expect(found.length).toBe(truth.length);
        found.forEach((t, i) => expect(Math.abs(t - truth[i])).toBeLessThan(1.5 / fps));
      });
    }
  }

  it('finds weak blinks in noise', () => {
    const { found, truth } = run({ fps: 30, every: 0.9, widthFrames: 1, amp: 30, noise: 2 });
    expect(found.length).toBe(truth.length);
  });

  it('does not count a lasting step (room light) as a blink', () => {
    const { found, truth } = run({ fps: 30, every: 2, widthFrames: 1, extra: (t) => (t > 10.1 ? 40 : 0) });
    // The step itself is never a blink; at most the one blink right after it is lost.
    expect(found.length).toBeGreaterThanOrEqual(truth.length - 1);
    for (const t of found) expect(truth.some((x) => Math.abs(x - t) < 0.05)).toBe(true);
  });

  it('ignores slow drift', () => {
    const { found, truth } = run({ fps: 30, every: 3, widthFrames: 2, extra: (t) => t * 1.5, seconds: 40 });
    expect(found.length).toBe(truth.length);
  });

  it('no blinks, no detections', () => {
    const { found } = run({ fps: 30, every: 1e9, widthFrames: 1, noise: 4 });
    expect(found).toEqual([]);
  });
});
