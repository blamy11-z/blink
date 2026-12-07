/**
 * Demo house: a drawn electricity meter whose pulse LED blinks for a pretend home. Switching a pretend
 * device off really lowers the blink rate, and the app reads it through the same detector as the camera —
 * so anyone can try Blink without standing next to a meter.
 */
import { sevenCanvas, sevenWidth } from './seven';
import type { Painter } from './source';

export const DEMO_IMP = 10000;

export interface DemoDevice {
  id: string;
  name: string;
  watts: number;
  on: boolean;
}

/** Typical standby draw (W), rounded from published measurements (IEA 4E, Energy Saving Trust, NRDC). */
export function demoDevices(): DemoDevice[] {
  return [
    { id: 'stb', name: 'Set-top box', watts: 17, on: true },
    { id: 'tv', name: 'TV', watts: 9, on: true },
    { id: 'console', name: 'Game console', watts: 12, on: true },
    { id: 'soundbar', name: 'Soundbar', watts: 8, on: true },
    { id: 'pc', name: 'Computer', watts: 6, on: true },
    { id: 'coffee', name: 'Coffee machine', watts: 4, on: true },
    { id: 'microwave', name: 'Microwave', watts: 3, on: true },
  ];
}

/** Fridge, router, alarm clock… what keeps running anyway. */
export const DEMO_ESSENTIALS = 92;

export class DemoHouse implements Painter {
  readonly w = 640;
  readonly h = 480;
  devices = demoDevices();
  private energy = 0.37; // blinks accumulated
  private lastT: number | null = null;
  private blinkAt = -1;
  private kwh = 4213.71;
  private grain: HTMLCanvasElement;

  constructor() {
    this.grain = document.createElement('canvas');
    this.grain.width = 256;
    this.grain.height = 256;
    const g = this.grain.getContext('2d')!;
    const img = g.createImageData(256, 256);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 14;
    }
    g.putImageData(img, 0, 0);
  }

  watts(): number {
    return DEMO_ESSENTIALS + this.devices.filter((d) => d.on).reduce((s, d) => s + d.watts, 0);
  }

  toggle(id: string, on?: boolean): DemoDevice | undefined {
    const d = this.devices.find((x) => x.id === id);
    if (d) d.on = on ?? !d.on;
    return d;
  }

  reset(): void {
    this.devices = demoDevices();
  }

  paint(ctx: CanvasRenderingContext2D, t: number): void {
    if (this.lastT !== null) {
      const dt = Math.min(0.5, t - this.lastT);
      const rate = (this.watts() * DEMO_IMP) / 3_600_000;
      this.energy += rate * dt;
      this.kwh += (this.watts() * dt) / 3_600_000;
      if (this.energy >= 1) {
        this.energy -= 1;
        this.blinkAt = t;
      }
    }
    this.lastT = t;
    const lit = t - this.blinkAt < 0.045;

    const { w, h } = this;
    // A hand that isn't perfectly still.
    const sx = Math.sin(t * 1.7) * 2.2 + Math.sin(t * 5.3) * 0.8;
    const sy = Math.cos(t * 1.3) * 1.8;
    ctx.save();
    ctx.fillStyle = '#3b3a36';
    ctx.fillRect(0, 0, w, h);
    ctx.translate(sx, sy);

    // Meter body.
    ctx.fillStyle = '#d8d5cd';
    roundRect(ctx, 70, 30, 500, 430, 22);
    ctx.fill();
    ctx.strokeStyle = '#b9b5ab';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#cbc7bd';
    roundRect(ctx, 100, 60, 440, 130, 10);
    ctx.fill();

    // LCD with the running total.
    ctx.fillStyle = '#9fae8f';
    roundRect(ctx, 130, 85, 380, 80, 6);
    ctx.fill();
    const reading = this.kwh.toFixed(1).padStart(7, '0');
    sevenCanvas(ctx, reading, 445 - sevenWidth(reading, 40), 98, 40, '#26301f');
    ctx.fillStyle = '#26301f';
    ctx.textAlign = 'right';
    ctx.font = '600 18px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('kWh', 495, 145);

    // Labels.
    ctx.textAlign = 'left';
    ctx.fillStyle = '#55524b';
    ctx.font = '600 17px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('1-phase static meter   230 V  50 Hz', 110, 230);
    ctx.font = '15px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('5(60) A    Class B', 110, 255);

    // Pulse LED (kWh) and a second, idle LED (kvarh).
    const lx = 380;
    const ly = 300;
    ctx.fillStyle = '#2a1110';
    ctx.beginPath();
    ctx.arc(lx, ly, 9, 0, Math.PI * 2);
    ctx.fill();
    if (lit) {
      const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, 26);
      g.addColorStop(0, 'rgba(255,90,70,1)');
      g.addColorStop(0.35, 'rgba(255,40,30,0.85)');
      g.addColorStop(1, 'rgba(255,40,30,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(lx, ly, 26, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#2a1110';
    ctx.beginPath();
    ctx.arc(lx + 120, ly, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#55524b';
    ctx.font = '600 14px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${DEMO_IMP} imp/kWh`, lx, ly + 34);
    ctx.fillText("kvarh", lx + 120, ly + 34);

    // Screws and a seal.
    ctx.fillStyle = '#a8a397';
    for (const [x, y] of [
      [110, 410],
      [530, 410],
    ]) {
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Sensor grain.
    ctx.drawImage(this.grain, -Math.random() * 128, -Math.random() * 128, w + 256, h + 256);
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
