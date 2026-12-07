/**
 * Blink detector on the LED brightness signal (already ring-subtracted, see sampleRoi).
 *
 * Real meters flash for 2–80 ms, so at 25–30 fps a blink is often a single frame, sometimes only partly
 * caught by the exposure. We learn the "off" level and the noise around it, and call a blink when the
 * signal jumps well clear of both; the blink ends when it falls back.
 */

const MIN_JUMP = 8;
const NOISE_K = 6;
/** Seconds: nothing real blinks faster than this (36 kW on a 1000 imp/kWh meter is 10 Hz). */
const MIN_GAP = 0.08;
/** Seconds: a "blink" longer than this is a lasting change in the scene. */
const MAX_PULSE = 0.6;

export class PulseDetector {
  private base: number | null = null;
  private noise = 2;
  private on: number | null = null;
  private inPulse = false;
  private lastPulse = -Infinity;
  private seen = 0;

  /** Feed one sample; when a blink has just ended, returns the time it started, else null. */
  push(t: number, v: number): number | null {
    if (this.base === null) {
      this.base = v;
      this.seen = 1;
      return null;
    }
    this.seen++;
    const base = this.base;
    const jump = Math.max(MIN_JUMP, NOISE_K * this.noise);
    const swing = this.on === null ? jump : Math.max(jump, 0.3 * (this.on - base));
    const up = base + swing;
    const down = base + Math.max(jump * 0.5, this.on === null ? 0 : 0.2 * (this.on - base));

    if (!this.inPulse) {
      if (v > up && this.seen > 3 && t - this.lastPulse >= MIN_GAP) {
        this.inPulse = true;
        this.lastPulse = t;
        this.on = this.on === null ? v : this.on + (v - this.on) * 0.3;
        return null;
      }
      // Track the off level and its noise.
      const d = v - base;
      const a = this.seen < 15 ? 0.3 : 0.05;
      if (v < up) {
        this.base = base + d * a;
        this.noise += (Math.abs(d) - this.noise) * a;
      }
      return null;
    }
    // In a blink: keep the brightest level, end when it falls back.
    if (this.on !== null && v > this.on) this.on += (v - this.on) * 0.3;
    if (v < down) {
      // A blink counts once it's over, so a lasting change (lamp switched on) never counts.
      this.inPulse = false;
      return this.lastPulse;
    } else if (t - this.lastPulse > MAX_PULSE) {
      // Too long for a blink: the scene changed (light on, phone moved). Start over from this level.
      this.inPulse = false;
      this.lastPulse = -Infinity;
      this.base = v;
      this.on = null;
      this.seen = 1;
    }
    return null;
  }

  reset(): void {
    this.base = null;
    this.on = null;
    this.inPulse = false;
    this.lastPulse = -Infinity;
    this.seen = 0;
    this.noise = 2;
  }
}
