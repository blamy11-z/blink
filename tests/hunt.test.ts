import { describe, expect, it } from 'vitest';
import { Hunt, splitMissed } from '../src/core/hunt';
import { schedule } from './synth';

const IMP = 1000;

describe('Hunt', () => {
  it('measures a 30 W device from clean intervals only', () => {
    // 400 W until the user switches the TV off at t=40 s, then 370 W.
    const blinks = schedule([[400, 40], [370, 140]], IMP);
    const h = new Hunt(IMP);
    h.begin(400);
    h.startStep(40, 400);
    const r = h.result(blinks);
    expect(r.status).toBe('done');
    expect(r.after!).toBeCloseTo(370, 0);
    expect(r.saved!).toBeCloseTo(30, 0);
  });

  it('ignores the interval that straddles the tap', () => {
    const blinks = [0, 9, 18, 27, /* tap at 30 */ 36, 49, 62];
    const h = new Hunt(IMP);
    h.startStep(30, 400);
    const r = h.result(blinks);
    // Clean: 36→49→62, 13 s each = 276.9 W. The 27→36 interval (mixed) is not used.
    expect(r.after!).toBeCloseTo(3_600_000 / (IMP * 13), 3);
    expect(r.intervals).toBe(2);
  });

  it('waits, then measures, then is done', () => {
    const h = new Hunt(IMP);
    h.startStep(10, 500); // 500 W → 400 W after
    expect(h.result([0, 9]).status).toBe('waiting');
    expect(h.result([0, 9, 12]).status).toBe('measuring');
    expect(h.result([0, 9, 12, 21]).status).toBe('measuring');
    expect(h.result([0, 9, 12, 21, 30]).status).toBe('done');
  });

  it('one long clean interval is enough at low power', () => {
    const h = new Hunt(IMP);
    h.startStep(10, 70);
    const r = h.result([0, 12, 72]); // 60 s → 60 W
    expect(r.status).toBe('done');
    expect(r.saved!).toBeCloseTo(10, 6);
  });

  it('save, remove, undo, total', () => {
    const h = new Hunt(IMP);
    h.begin(400);
    h.startStep(10, 400);
    const d = h.save('TV', [11, 20.73, 30.46])!; // 9.73 s ≈ 370 W → 30 W
    expect(d.name).toBe('TV');
    expect(h.stepping).toBe(false);
    h.startStep(40, 370);
    h.save('Router', [41, 51, 61]); // 360 W → 10 W
    expect(h.savedWatts()).toBeCloseTo(40, 0);
    h.remove(d.id);
    expect(h.devices.map((x) => x.name)).toEqual(['Router']);
    h.undo();
    expect(h.devices.map((x) => x.name).sort()).toEqual(['Router', 'TV']);
    h.devices[0].keepOff = false;
    expect(h.savedWatts()).toBeLessThan(40);
  });

  it('a negative change (something switched on) saves as 0 W', () => {
    const h = new Hunt(IMP);
    h.startStep(0, 300);
    const d = h.save('Oops', [1, 10, 19]); // 400 W
    expect(d!.watts).toBe(0);
  });
});

describe('Hunt tells a real change from frame jitter', () => {
  const frame = 1 / 30;
  const snap = (t: number) => Math.round(t / frame) * frame;

  it('nothing switched off at 1200 W: after six blinks, the change is below the noise', () => {
    const h = new Hunt(1000);
    h.begin(1200);
    h.startStep(10, 1200);
    // 3 s per blink, every blink time snapped to a camera frame, with an extra frame of lag now and then.
    const blinks = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => snap(10.5 + i * 3 + (i % 3 === 1 ? frame : 0)));
    let r = h.result(blinks.slice(0, 3));
    expect(r.status).toBe('measuring');
    r = h.result(blinks);
    expect(r.status).toBe('done');
    expect(r.want).toBe(6);
    expect(Math.abs(r.saved!)).toBeLessThan(r.resolution);
  });

  it('12 W off a 151 W home is sure after two blinks', () => {
    const h = new Hunt(10000);
    h.begin(151);
    h.startStep(5, 151);
    const iv = 3_600_000 / (10000 * 139);
    const r = h.result([5.4, 5.4 + iv, 5.4 + 2 * iv].map(snap));
    expect(r.status).toBe('done');
    expect(r.want).toBe(2);
    expect(r.saved!).toBeGreaterThan(r.resolution * 3);
    expect(r.saved!).toBeCloseTo(12, 0);
  });
});

describe('Hunt survives a missed blink', () => {
  it('splits an interval that is twice the others', () => {
    expect(splitMissed([3, 6.02, 3])).toEqual([3, 3.01, 3.01, 3]);
    expect(splitMissed([3, 4.5])).toEqual([3, 4.5]);
  });
  it('nothing switched off, one blink missed: still no change', () => {
    const h = new Hunt(1000);
    h.startStep(10, 1200);
    const r = h.result([11, 14, 20, 23, 26, 29, 32]);
    expect(r.status).toBe('done');
    expect(Math.abs(r.saved!)).toBeLessThan(r.resolution);
  });
});
