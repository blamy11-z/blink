/**
 * Seven-segment digits, like the meter's own display. Drawn as polygons, so no font is needed.
 * Each character cell is 12 × 20 units; unlit segments are drawn faintly ("ghost" segments).
 */

//            a  b  c  d  e  f  g
const MAP: Record<string, number[]> = {
  '0': [1, 1, 1, 1, 1, 1, 0],
  '1': [0, 1, 1, 0, 0, 0, 0],
  '2': [1, 1, 0, 1, 1, 0, 1],
  '3': [1, 1, 1, 1, 0, 0, 1],
  '4': [0, 1, 1, 0, 0, 1, 1],
  '5': [1, 0, 1, 1, 0, 1, 1],
  '6': [1, 0, 1, 1, 1, 1, 1],
  '7': [1, 1, 1, 0, 0, 0, 0],
  '8': [1, 1, 1, 1, 1, 1, 1],
  '9': [1, 1, 1, 1, 0, 1, 1],
  '-': [0, 0, 0, 0, 0, 0, 1],
  ' ': [0, 0, 0, 0, 0, 0, 0],
};

const CELL = 12;
const HEIGHT = 20;

/** Segment polygons for a cell at x = 0, as point lists. */
function segments(): number[][][] {
  const t = 1.1; // half thickness
  const hz = (y: number) => [
    [2, y],
    [2 + t, y - t],
    [9 - t, y - t],
    [9, y],
    [9 - t, y + t],
    [2 + t, y + t],
  ];
  const vt = (x: number, y0: number, y1: number) => [
    [x, y0],
    [x + t, y0 + t],
    [x + t, y1 - t],
    [x, y1],
    [x - t, y1 - t],
    [x - t, y0 + t],
  ];
  return [hz(1.5), vt(9.6, 2.1, 9.4), vt(9.6, 10.6, 17.9), hz(18.5), vt(1.4, 10.6, 17.9), vt(1.4, 2.1, 9.4), hz(10)];
}
const SEGS = segments();

/** Characters to cells: a '.' attaches to the previous digit as a decimal point. */
function cells(text: string): { ch: string; dot: boolean }[] {
  const out: { ch: string; dot: boolean }[] = [];
  for (const ch of text) {
    if (ch === '.' && out.length) out[out.length - 1].dot = true;
    else out.push({ ch: MAP[ch] ? ch : ' ', dot: false });
  }
  return out;
}

const skew = (x: number, y: number) => [x + (HEIGHT - y) * 0.1, y];

/** SVG markup for `text`, right-aligned in `width` cells. */
export function sevenSvg(text: string, width: number, on = 'currentColor', ghost = 'currentColor'): string {
  const cs = cells(text);
  while (cs.length < width) cs.unshift({ ch: ' ', dot: false });
  let paths = '';
  cs.forEach((c, i) => {
    const ox = i * CELL;
    const lit = MAP[c.ch];
    SEGS.forEach((seg, k) => {
      const d = seg.map(([x, y], j) => {
        const [sx, sy] = skew(x + ox, y);
        return `${j ? 'L' : 'M'}${sx.toFixed(2)} ${sy.toFixed(2)}`;
      });
      paths += `<path d="${d.join('')}Z" fill="${lit[k] ? on : ghost}" ${lit[k] ? '' : 'opacity="0.09"'}/>`;
    });
    const [dx, dy] = skew(ox + 11.2, 18.6);
    paths += `<circle cx="${dx.toFixed(2)}" cy="${dy.toFixed(2)}" r="1.1" fill="${c.dot ? on : ghost}" ${c.dot ? '' : 'opacity="0.09"'}/>`;
  });
  return `<svg viewBox="-1 0 ${cs.length * CELL + 2} ${HEIGHT}" aria-hidden="true">${paths}</svg>`;
}

/** Draw `text` with its top-left at (x, y), each cell `cell` px wide. */
export function sevenCanvas(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, cell: number, color: string, ghost = 0.08): void {
  const k = cell / CELL;
  cells(text).forEach((c, i) => {
    const lit = MAP[c.ch];
    SEGS.forEach((seg, s) => {
      ctx.beginPath();
      seg.forEach(([px, py], j) => {
        const [sx, sy] = skew(px + i * CELL, py);
        if (j) ctx.lineTo(x + sx * k, y + sy * k);
        else ctx.moveTo(x + sx * k, y + sy * k);
      });
      ctx.closePath();
      ctx.globalAlpha = lit[s] ? 1 : ghost;
      ctx.fillStyle = color;
      ctx.fill();
    });
    if (c.dot) {
      const [dx, dy] = skew(i * CELL + 11.2, 18.6);
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(x + dx * k, y + dy * k, 1.1 * k, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  ctx.globalAlpha = 1;
}

/** Width in px of `text` drawn with sevenCanvas. */
export function sevenWidth(text: string, cell: number): number {
  return cells(text).length * cell;
}
