/**
 * The standby hunt: switch things off one by one, and see how many watts each one was taking.
 *
 * Each step starts when the user says "I switched something off". The interval running at that moment mixes
 * before and after, so a step only uses intervals whose both blinks came after the tap ("clean" intervals).
 */
import { wattsFromInterval } from './power';

export interface Device {
  id: string;
  name: string;
  /** Watts it was taking while "off". */
  watts: number;
  /** The user plans to keep it unplugged / switched off at the wall. */
  keepOff: boolean;
}

export type StepStatus = 'waiting' | 'measuring' | 'done';

export interface StepResult {
  status: StepStatus;
  /** Clean intervals so far. */
  intervals: number;
  /** Power after switching off (needs ≥ 1 clean interval). */
  after: number | null;
  /** before − after. */
  saved: number | null;
  /** Smallest change this step can tell apart from timing noise (one camera frame per blink), in watts. */
  resolution: number;
  /** Clean intervals this step wants before it is sure (grows when the change is close to the noise). */
  want: number;
}

/**
 * Clean intervals needed: at least two, more while the change is still close to the timing noise, at most
 * six. One is enough when it's long (low power: blinks are minutes apart).
 */
const NEED = 2;
const MAX_NEED = 6;
const LONG_INTERVAL = 45;
/** The smallest share of the whole-home load a step will report. */
const FLOOR = 0.015;
/** A change counts once it's this many times the noise. */
const SURE = 3;

/**
 * A blink the camera missed (someone walked past, a reflection) shows up as one interval two or three times
 * the others. Split those back. The shortest interval is the reference: after a switch, power only drops,
 * so a real change makes every interval longer, not just one.
 */
export function splitMissed(iv: number[]): number[] {
  if (iv.length < 2) return iv;
  const ref = Math.min(...iv);
  const out: number[] = [];
  for (const x of iv) {
    const k = Math.round(x / ref);
    if (k >= 2 && k <= 4 && Math.abs(x / k - ref) / ref < 0.08) for (let i = 0; i < k; i++) out.push(x / k);
    else out.push(x);
  }
  return out;
}

let counter = 0;
const newId = () => `d${Date.now().toString(36)}${(counter++).toString(36)}`;

export class Hunt {
  /** Whole-home power when the hunt started. */
  start: number | null = null;
  devices: Device[] = [];
  private step: { at: number; before: number } | null = null;
  private undone: Device[] = [];

  constructor(
    public imp: number,
    /** Camera frame period: every blink time is off by up to one frame. */
    public frameDt = 1 / 30,
  ) {}

  /** Start (or restart) hunting from this whole-home reading. Devices found earlier stay. */
  begin(watts: number): void {
    this.start = watts;
    this.step = null;
  }

  /** The user just switched something off. `before`: power right before. */
  startStep(at: number, before: number): void {
    this.step = { at, before };
  }

  get stepping(): boolean {
    return this.step !== null;
  }

  get stepBefore(): number | null {
    return this.step?.before ?? null;
  }

  /** Where the step is, given every blink time so far. */
  result(blinks: number[]): StepResult {
    const none = { intervals: 0, after: null, saved: null, resolution: 0, want: NEED };
    if (!this.step) return { status: 'waiting', ...none };
    const before = this.step.before;
    const clean = blinks.filter((t) => t > this.step!.at);
    const iv = splitMissed(clean.slice(1).map((t, i) => t - clean[i]));
    if (iv.length === 0) return { status: clean.length ? 'measuring' : 'waiting', ...none };

    const measure = (n: number) => {
      const span = iv.slice(0, n).reduce((s, x) => s + x, 0);
      const after = wattsFromInterval(span / n, this.imp);
      // Both ends of the span can be a frame off; the "before" reading carries about the same again.
      // Phone cameras sometimes hand frames over late, so never trust less than 1.5 % of the whole home.
      const timing = (after * 2 * this.frameDt) / span + (before * this.frameDt) / (span + 10);
      const resolution = Math.max(0.3, timing, before * FLOOR);
      return { after, saved: before - after, resolution };
    };

    // The first point where the answer is good enough: then it's frozen, so what the user saw is what's saved.
    if (iv[0] >= LONG_INTERVAL) return { status: 'done', intervals: iv.length, want: 1, ...measure(1) };
    for (let n = NEED; n <= Math.min(iv.length, MAX_NEED); n++) {
      const m = measure(n);
      if (Math.abs(m.saved) >= SURE * m.resolution || n === MAX_NEED) {
        return { status: 'done', intervals: iv.length, want: n, ...m };
      }
    }
    const m = measure(iv.length);
    const want = iv.length < NEED ? NEED : Math.min(MAX_NEED, iv.length + 1);
    return { status: 'measuring', intervals: iv.length, want, ...m };
  }

  /** Save the finished step as a device. Returns it, or null when there is nothing to save. */
  save(name: string, blinks: number[]): Device | null {
    const r = this.result(blinks);
    if (r.saved === null) return null;
    const d: Device = { id: newId(), name: name.trim() || 'Something', watts: Math.max(0, r.saved), keepOff: true };
    this.devices.push(d);
    this.undone = [];
    this.step = null;
    return d;
  }

  cancel(): void {
    this.step = null;
  }

  remove(id: string): void {
    const i = this.devices.findIndex((d) => d.id === id);
    if (i >= 0) this.undone.push(...this.devices.splice(i, 1));
  }

  undo(): void {
    const d = this.undone.pop();
    if (d) this.devices.push(d);
  }

  /** Watts the user plans to cut. */
  savedWatts(): number {
    return this.devices.filter((d) => d.keepOff).reduce((s, d) => s + d.watts, 0);
  }
}
