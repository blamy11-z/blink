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
}

/** Clean intervals needed; one is enough when it's long (low power: blinks are minutes apart). */
const NEED = 2;
const LONG_INTERVAL = 45;

let counter = 0;
const newId = () => `d${Date.now().toString(36)}${(counter++).toString(36)}`;

export class Hunt {
  /** Whole-home power when the hunt started. */
  start: number | null = null;
  devices: Device[] = [];
  private step: { at: number; before: number } | null = null;
  private undone: Device[] = [];

  constructor(public imp: number) {}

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
    if (!this.step) return { status: 'waiting', intervals: 0, after: null, saved: null };
    const clean = blinks.filter((t) => t > this.step!.at);
    const iv = clean.slice(1).map((t, i) => t - clean[i]);
    if (iv.length === 0) return { status: clean.length ? 'measuring' : 'waiting', intervals: 0, after: null, saved: null };
    const done = iv.length >= NEED || iv[0] >= LONG_INTERVAL;
    // Once done, the number is frozen: what the user saw is what gets saved.
    const used = done ? iv.slice(0, iv[0] >= LONG_INTERVAL ? 1 : NEED) : iv;
    const mean = used.reduce((s, x) => s + x, 0) / used.length;
    const after = wattsFromInterval(mean, this.imp);
    return { status: done ? 'done' : 'measuring', intervals: iv.length, after, saved: this.step.before - after };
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
