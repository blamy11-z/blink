import { describe, expect, it } from 'vitest';
import { Hunt } from '../src/core/hunt';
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
    h.startStep(10, 400);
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
