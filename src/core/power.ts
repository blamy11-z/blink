/**
 * Turning meter blinks into watts.
 *
 * Every blink of the meter's pulse LED is a fixed slice of energy: 1/imp kWh.
 * So the time between blinks gives the average power over that time:
 *   P [W] = 3 600 000 / (imp × seconds)
 */

export function wattsFromInterval(seconds: number, imp: number): number {
  return 3_600_000 / (imp * seconds);
}

const MAX_INTERVALS = 10;
/** How far an interval may sit from k × median and still count as k blinks (a blink we missed). */
const MULTIPLE_TOLERANCE = 0.12;
/** Two intervals in a row this far from the median means the load changed. */
const CHANGE = 0.2;

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** How many blink-intervals an interval really holds, given the typical one. */
function blinksIn(interval: number, typical: number): number {
  const k = Math.round(interval / typical);
  if (k >= 2 && Math.abs(interval / (k * typical) - 1) < MULTIPLE_TOLERANCE) return k;
  return 1;
}

export class PowerEstimator {
  private all: number[] = [];
  /** Index into `all` where the current steady stretch starts. */
  private start = 0;

  constructor(public imp: number) {}

  reset(): void {
    this.all = [];
    this.start = 0;
  }

  addPulse(t: number): void {
    const last = this.all[this.all.length - 1];
    if (last !== undefined && t <= last) return;
    this.all.push(t);
    if (this.all.length > 600) {
      const drop = this.all.length - 400;
      this.all.splice(0, drop);
      this.start = Math.max(0, this.start - drop);
    }
    this.detectChange();
  }

  /** Intervals of the current steady stretch, newest last. */
  private intervals(): number[] {
    const out: number[] = [];
    for (let i = Math.max(this.start + 1, 1); i < this.all.length; i++) out.push(this.all[i] - this.all[i - 1]);
    return out;
  }

  private detectChange(): void {
    const iv = this.intervals();
    if (iv.length < 4) return;
    const ref = median(iv.slice(0, -2));
    const a = iv[iv.length - 2];
    const b = iv[iv.length - 1];
    const dev = (x: number) => x / ref - 1;
    const missed = (x: number) => blinksIn(x, ref) > 1;
    if (missed(a) || missed(b)) return;
    if (Math.abs(dev(a)) > CHANGE && Math.abs(dev(b)) > CHANGE && Math.sign(dev(a)) === Math.sign(dev(b))) {
      // New stretch starts at the blink that opened interval `a`.
      this.start = this.all.length - 3;
    }
  }

  watts(): number | null {
    const iv = this.intervals().slice(-MAX_INTERVALS);
    if (iv.length === 0) return null;
    if (iv.length < 3) {
      const span = iv.reduce((s, x) => s + x, 0);
      return wattsFromInterval(span / iv.length, this.imp);
    }
    const typical = median(iv);
    let blinks = 0;
    let span = 0;
    for (const x of iv) {
      blinks += blinksIn(x, typical);
      span += x;
    }
    return wattsFromInterval(span / blinks, this.imp);
  }

  /** Seconds between blinks at the current estimate. */
  private typicalInterval(): number | null {
    const w = this.watts();
    return w === null ? null : 3_600_000 / (this.imp * w);
  }

  lastPulse(): number | null {
    return this.all.length ? this.all[this.all.length - 1] : null;
  }

  /**
   * While we wait for a late blink, power can't be above what one blink over the elapsed time means.
   * Returns null while the wait is still normal for the current estimate.
   */
  upperBound(now: number): number | null {
    const last = this.lastPulse();
    if (last === null) return null;
    const waited = now - last;
    if (waited <= 0) return null;
    const typical = this.typicalInterval();
    if (typical !== null && waited <= typical) return null;
    return wattsFromInterval(waited, this.imp);
  }

  /** Seconds until the next blink is expected (0 when overdue), or null without an estimate. */
  nextPulseEta(now: number): number | null {
    const last = this.lastPulse();
    const typical = this.typicalInterval();
    if (last === null || typical === null) return null;
    return Math.max(0, typical - (now - last));
  }

  pulsesSince(t: number): number[] {
    return this.all.filter((p) => p > t);
  }

  count(): number {
    return this.all.length;
  }
}
