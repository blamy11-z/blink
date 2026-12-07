/** A picture of the result to share (or save when sharing files isn't supported). */
import type { Device } from './core/hunt';
import { sevenCanvas, sevenWidth } from './seven';

export interface ShareData {
  watts: number;
  kwh: number;
  money: string;
  co2: number;
  devices: Device[];
}

export async function drawCard(d: ShareData): Promise<HTMLCanvasElement> {
  await document.fonts.ready;
  const c = document.createElement('canvas');
  c.width = 1080;
  c.height = 1350;
  const x = c.getContext('2d')!;
  x.fillStyle = '#f2eee5';
  x.fillRect(0, 0, c.width, c.height);

  // The LED.
  x.fillStyle = '#e0362c';
  x.beginPath();
  x.arc(110, 130, 22, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = 'rgba(224,54,44,0.18)';
  x.beginPath();
  x.arc(110, 130, 48, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = '#1e1c18';
  x.font = '600 46px "Bricolage Grotesque Variable", sans-serif';
  x.fillText('Blink', 180, 146);

  x.font = '500 54px "Bricolage Grotesque Variable", sans-serif';
  x.fillText('My home was wasting', 90, 330);

  // LCD panel with the watts.
  x.fillStyle = '#b9c4a7';
  roundRect(x, 90, 380, 900, 300, 26);
  x.fill();
  const value = String(Math.round(d.watts)).padStart(4, ' ');
  sevenCanvas(x, value, 800 - sevenWidth(value, 120), 430, 120, '#1f2a1c');
  x.fillStyle = '#1f2a1c';
  x.textAlign = 'right';
  x.font = '600 80px "Bricolage Grotesque Variable", sans-serif';
  x.fillText('W', 930, 610);
  x.textAlign = 'left';

  x.fillStyle = '#1e1c18';
  x.font = '500 54px "Bricolage Grotesque Variable", sans-serif';
  x.fillText('on standby. Found it, switched it off.', 90, 790);

  x.font = '600 64px "Bricolage Grotesque Variable", sans-serif';
  const row = [`${Math.round(d.kwh)} kWh`, d.money, `${Math.round(d.co2)} kg CO₂`];
  row.forEach((t, i) => x.fillText(t, 90, 930 + i * 90));
  x.font = '400 40px "Bricolage Grotesque Variable", sans-serif';
  x.fillStyle = '#6b665c';
  x.fillText('saved every year', 90, 1210);
  const top = d.devices
    .slice(0, 3)
    .map((v) => v.name)
    .join(', ');
  if (top) x.fillText(`Biggest: ${top}`.slice(0, 48), 90, 1265);
  return c;
}

export async function shareCard(d: ShareData): Promise<void> {
  const canvas = await drawCard(d);
  const blob: Blob = await new Promise((res) => canvas.toBlob((b) => res(b!), 'image/png'));
  const file = new File([blob], 'blink-result.png', { type: 'image/png' });
  const text = `My home was wasting ${Math.round(d.watts)} W on standby — ${Math.round(d.kwh)} kWh a year. Found with Blink.`;
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text });
      return;
    } catch {
      /* cancelled: fall through to download */
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'blink-result.png';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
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
