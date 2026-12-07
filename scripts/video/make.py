"""Builds media/demo.mp4 from what scripts/video/record.ts wrote to .video/.

1920x1080, 30 fps, in the app's night look. Scenes follow the recorded sections:
  intro, outro   the torch-lit meter full screen, text on the left
  meter .. impact  the phone on the left, what is happening on the right
  robust         six of the stress-test clips playing in a grid
Narration is placed where it was spoken during the recording; waits marked as cuts are removed.

Usage: python -I scripts/video/make.py [out.mp4]
"""
import json
import subprocess
import sys
import textwrap
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent.parent
V = ROOT / '.video'
PREVIEW = [float(x) for x in sys.argv[2:]] if len(sys.argv) > 1 and sys.argv[1] == '--at' else None
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 and not PREVIEW else ROOT / 'media' / 'demo.mp4'
OUT.parent.mkdir(exist_ok=True)
FPS, W, H = 30, 1920, 1080

# The app's night palette (src/theme.css).
BG = (14, 21, 34)
PANEL = (23, 32, 51)
INK = (237, 240, 245)
MUTED = (143, 155, 177)
WARM = (255, 226, 160)
LED = (255, 70, 53)
GREEN = (150, 214, 140)
LINE = (44, 56, 80)

FONT = ROOT / 'node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-wght-normal.woff2'
_fonts = {}


def font(size, weight=700):
    k = (size, weight)
    if k not in _fonts:
        f = ImageFont.truetype(str(FONT), size)
        f.set_variation_by_axes([weight])
        _fonts[k] = f
    return _fonts[k]


tl = json.loads((V / 'timeline.json').read_text())
frames = tl['frames']
events = sorted(tl['events'], key=lambda e: e['t'])
hero = json.loads((V / 'hero.json').read_text())
T0 = next(e['t'] for e in events if e['type'] == 'section')
END = next(e['t'] for e in events if e['type'] == 'end')
CUTS = list(zip([e['t'] for e in events if e['type'] == 'cutStart'], [e['t'] for e in events if e['type'] == 'cutEnd']))


def to_out(t):
    o = t - T0
    for a, b in CUTS:
        if t >= b:
            o -= b - a
        elif t > a:
            return None
    return o / 1000


def to_src(s):
    t = T0 + s * 1000
    for a, b in CUTS:
        if t > a:
            t += b - a
    return t


DUR = to_out(END)
NF = int(DUR * FPS)
CUT_OUT = [to_out(a) for a, _ in CUTS]
SECTIONS = [(to_out(e['t']), e['id']) for e in events if e['type'] == 'section']
NARR = [dict(e, s=to_out(e['t'])) for e in events if e['type'] == 'narr']
ZOOMS = [dict(e, s=to_out(e['t'])) for e in events if e['type'] == 'zoom' and to_out(e['t']) is not None]
TOUCH = [dict(e, s=to_out(e['t'])) for e in events if e['type'] == 'touch' and to_out(e['t']) is not None]
STAT_AT = next(to_out(e['t']) for e in events if e['type'] == 'stat')
narr_starts = [n['s'] for n in NARR]


def section_at(s):
    cur = SECTIONS[0]
    for sec in SECTIONS:
        if sec[0] <= s:
            cur = sec
    return cur


# ——— phone frames ———
ftimes = np.array([f['t'] for f in frames])
_cache = {}


def phone_frame(t):
    i = max(0, int(np.searchsorted(ftimes, t, side='right')) - 1)
    f = frames[i]['file']
    if f not in _cache:
        if len(_cache) > 40:
            _cache.clear()
        _cache[f] = Image.open(f).convert('RGB')
    return _cache[f]


htimes = np.array([h['t'] for h in hero])
HSPAN = htimes[-1] - htimes[0]
_hcache = {}


def hero_frame(s):
    t = htimes[0] + (s * 1000) % HSPAN
    i = max(0, int(np.searchsorted(htimes, t, side='right')) - 1)
    f = hero[i]['file']
    if f not in _hcache:
        if len(_hcache) > 20:
            _hcache.clear()
        im = Image.open(f).convert('RGB')
        if im.size != (W, H):
            im = im.resize((W, H), Image.LANCZOS)
        _hcache[f] = im
    return _hcache[f]


# ——— phone layout ———
SH = 940
SW = round(780 * SH / 1688)
PX, PY = 210, (H - SH) // 2
BZ = 12


def rounded(w, h, r):
    m = Image.new('L', (w, h), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, w - 1, h - 1), r, fill=255)
    return m


SCREEN_MASK = rounded(SW, SH, 44)
PHONE_BODY = Image.new('RGBA', (SW + 2 * BZ, SH + 2 * BZ), (0, 0, 0, 0))
ImageDraw.Draw(PHONE_BODY).rounded_rectangle((0, 0, SW + 2 * BZ - 1, SH + 2 * BZ - 1), 56, fill=(5, 8, 13, 255), outline=(52, 64, 88, 255), width=2)
SHADOW = Image.new('RGBA', (W, H), (0, 0, 0, 0))
ImageDraw.Draw(SHADOW).rounded_rectangle((PX - BZ + 10, PY - BZ + 30, PX + SW + BZ + 10, PY + SH + BZ + 40), 56, fill=(0, 0, 0, 150))
SHADOW = SHADOW.filter(ImageFilter.GaussianBlur(30))


def ease(x):
    x = min(1, max(0, x))
    return x * x * (3 - 2 * x)


def zoom_at(s):
    """(z, cx, cy) in CSS px of the phone screen (390x844)."""
    for zm in ZOOMS:
        a, d = zm['s'], zm['ms'] / 1000
        if a - 0.05 <= s <= a + d + 0.5:
            k = ease((s - a) / 0.5) if s < a + d else 1 - ease((s - a - d) / 0.5)
            return 1 + (zm['z'] - 1) * k, zm['x'], zm['y']
    return 1, 195, 422


def screen_img(s):
    t = to_src(s)
    img = phone_frame(t)
    # Just after a cut, cross-fade from the last frame before it.
    for c in CUT_OUT:
        if c is not None and c <= s < c + 0.25:
            prev = phone_frame(CUTS[CUT_OUT.index(c)][0] - 1)
            img = Image.blend(prev, img, (s - c) / 0.25)
    z, cx, cy = zoom_at(s)
    sx, sy = img.width / 390, img.height / 844
    if z > 1.001:
        w, h = img.width / z, img.height / z
        x0 = min(max(cx * sx - w / 2, 0), img.width - w)
        y0 = min(max(cy * sy - h / 2, 0), img.height - h)
        img = img.crop((round(x0), round(y0), round(x0 + w), round(y0 + h)))
        zoomed = (x0, y0, w, h)
    else:
        zoomed = (0, 0, img.width, img.height)
    img = img.resize((SW, SH), Image.LANCZOS)
    # Touches: a soft ring where the finger went down.
    d = ImageDraw.Draw(img, 'RGBA')
    for tp in TOUCH:
        age = s - tp['s']
        if 0 <= age < 0.55:
            x0, y0, w, h = zoomed
            px = (tp['x'] * sx - x0) / w * SW
            py = (tp['y'] * sy - y0) / h * SH
            r = 22 + 26 * age / 0.55
            a = int(170 * (1 - age / 0.55))
            d.ellipse((px - r, py - r, px + r, py + r), fill=(255, 255, 255, a // 3), outline=(255, 255, 255, a), width=3)
    return img


def draw_phone(canvas, s):
    canvas.alpha_composite(SHADOW)
    canvas.alpha_composite(PHONE_BODY, (PX - BZ, PY - BZ))
    canvas.paste(screen_img(s), (PX, PY), SCREEN_MASK)


# ——— text ———
def wrap_lines(text, f, width):
    words, lines, cur = text.split(), [], ''
    for w in words:
        test = (cur + ' ' + w).strip()
        if f.getlength(test) <= width:
            cur = test
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def text_block(d, x, y, text, f, fill, width, lh=1.18):
    for line in wrap_lines(text, f, width):
        d.text((x, y), line, font=f, fill=fill)
        y += round(f.size * lh)
    return y


def current_narr(s):
    for n in NARR:
        if n['s'] <= s < n['s'] + n['ms'] / 1000 + 0.15:
            return n['text']
    return None


def fade_in(s, a, dur=0.45):
    return ease((s - a) / dur)


RIGHT_X = PX + SW + 150
RIGHT_W = W - RIGHT_X - 140

real_w = round(tl['real'])
PANELS = {
    'meter': ('One blink, one watt-hour.', 'Electronic meters have a small light marked with a number like 1000 imp/kWh. It blinks for every watt-hour your home uses. The gap between blinks is the power.'),
    'real': ('A real meter, filmed by hand.', f'Blink found the light on its own and read {real_w:,} W. The app as it is, with the camera playing real footage.'),
    'demo': ('The standby hunt.', 'Switch one thing off at the wall, tap it, and Blink measures how many watts disappeared.'),
    'impact': ('Measured, not guessed.', 'Every device comes with its own number from your own meter: kWh, money and CO2 a year for your country.'),
}
CREDIT = 'Footage: Free Circuit Lab on YouTube (6400 imp/kWh meter)'


def phone_scene(s, sec_start, sec):
    c = Image.new('RGBA', (W, H), BG + (255,))
    glow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse((PX - 300, PY - 200, PX + SW + 300, PY + SH + 100), fill=(30, 44, 70, 255))
    c.alpha_composite(glow.filter(ImageFilter.GaussianBlur(160)))
    draw_phone(c, s)
    d = ImageDraw.Draw(c)
    title, body = PANELS[sec]
    k = fade_in(s, sec_start + 0.1)
    ty = 250 - round(16 * (1 - k))
    col = lambda rgb: tuple(round(BG[i] + (rgb[i] - BG[i]) * k) for i in range(3))
    y = text_block(d, RIGHT_X, ty, title, font(76, 760), col(INK), RIGHT_W, 1.05)
    y = text_block(d, RIGHT_X, y + 26, body, font(34, 400), col(MUTED), min(RIGHT_W, 860), 1.38)
    if sec == 'real':
        d.text((RIGHT_X, y + 22), CREDIT, font=font(24, 500), fill=col((110, 122, 146)))
    sub = current_narr(s)
    if sub:
        d.line((RIGHT_X, 772, RIGHT_X + 60, 772), fill=LED, width=4)
        text_block(d, RIGHT_X, 800, sub, font(36, 600), INK, min(RIGHT_W, 900), 1.3)
    return c


def left_shade():
    g = np.linspace(1, 0, W)[None, :] ** 1.6
    a = (np.clip(g * 1.25, 0, 1) * 225).astype(np.uint8)
    a = np.repeat(a, H, axis=0)
    im = Image.new('RGBA', (W, H), BG + (0,))
    im.putalpha(Image.fromarray(a))
    return im


SHADE = left_shade()
BOTTOM = Image.new('RGBA', (W, H), (0, 0, 0, 0))
_b = np.zeros((H, W), np.uint8)
_b[H - 300:] = (np.linspace(0, 1, 300) ** 1.5 * 200).astype(np.uint8)[:, None]
BOTTOM.putalpha(Image.fromarray(_b))
BOTTOM = Image.composite(Image.new('RGBA', (W, H), BG + (255,)), BOTTOM, BOTTOM)


def subtitle_bottom(d, s):
    sub = current_narr(s)
    if not sub:
        return
    f = font(38, 600)
    lines = wrap_lines(sub, f, 1300)
    y = H - 70 - len(lines) * 50
    for line in lines:
        d.text(((W - f.getlength(line)) / 2, y), line, font=f, fill=INK)
        y += 50


INTRO_CARDS = [
    # (narration index within the intro, big, small)
    (0, '3 a.m.', "Everyone's asleep. The house isn't."),
    (1, 'Never really off.', 'TV boxes, consoles, chargers, speakers.'),
    (2, None, None),
    (3, 'Invisible, so nobody switches it off.', ''),
]


def intro_scene(s, sec_start):
    c = hero_frame(s).convert('RGBA')
    c.alpha_composite(SHADE)
    c.alpha_composite(BOTTOM)
    d = ImageDraw.Draw(c)
    ns = [n for n in NARR if section_at(n['s'] + 0.01)[1] == 'intro']
    idx = max([i for i, n in enumerate(ns) if n['s'] - 0.2 <= s] or [0])
    k = fade_in(s, ns[idx]['s'] - 0.2 if idx else sec_start + 0.3)
    col = lambda rgb: tuple(round(30 + (rgb[i] - 30) * k) for i in range(3))
    x, y = 150, 330
    if idx == 2:
        d.text((x, y - 40), '164 W', font=font(190, 800), fill=col(WARM))
        d.text((x, y + 190), 'average always-on load,', font=font(44, 500), fill=col(INK))
        d.text((x, y + 246), '70,000 California homes', font=font(44, 500), fill=col(INK))
        d.text((x, y + 316), 'NRDC, Home Idle Load study, 2015', font=font(26, 500), fill=col(MUTED))
    else:
        _, big, small = INTRO_CARDS[idx]
        y = text_block(d, x, y, big, font(104 if idx == 0 else 84, 780), col(INK), 900, 1.04)
        if small:
            text_block(d, x, y + 24, small, font(42, 500), col(MUTED), 820, 1.3)
    d.ellipse((x, 160, x + 22, 182), fill=LED)
    d.text((x + 38, 150), 'Blink', font=font(40, 700), fill=INK)
    subtitle_bottom(d, s)
    return c


# ——— robustness grid ———
GRID = [
    ('.scratch/life/a4-600w-heavy.mp4', 'Heavy shake', '600 W', 'reads 600 W'),
    ('.scratch/life/b5-600w-everything.mp4', 'Glare, screen, shadow, room light', '600 W', 'reads 600 W'),
    ('.scratch/life2/e4-led-by-text-heavy.mp4', 'Light next to text, heavy shake', '600 W', 'reads 600 W'),
    ('.scratch/life/c3-300w-3200imp-heavy.mp4', '3200 imp/kWh, heavy shake', '300 W', 'reads 300 W'),
    ('.scratch/life3/g1-1500w-heavy-all.mp4', 'Everything at once', '1500 W', 'reads 1500 W'),
    ('.scratch/life3/h1-noled-heavy.mp4', 'No light at all', '', 'no reading, as it should'),
]
caps = [cv2.VideoCapture(str(ROOT / g[0])) for g in GRID]
TW, TH = 460, 345
GX0 = (W - (3 * TW + 2 * 28)) // 2
GY0 = 215
_last = [None] * len(GRID)


def grid_tile(i):
    ok, fr = caps[i].read()
    if not ok:
        caps[i].set(cv2.CAP_PROP_POS_FRAMES, 0)
        ok, fr = caps[i].read()
    if ok:
        _last[i] = Image.fromarray(cv2.cvtColor(cv2.resize(fr, (TW, TH), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2RGB))
    return _last[i]


TILE_MASK = rounded(TW, TH, 18)


def robust_scene(s, sec_start):
    c = Image.new('RGBA', (W, H), BG + (255,))
    d = ImageDraw.Draw(c)
    k = fade_in(s, sec_start + 0.1)
    col = lambda rgb: tuple(round(BG[i] + (rgb[i] - BG[i]) * k) for i in range(3))
    d.text((GX0, 64), '36 simulated hand-held clips. Every reading within 3%.', font=font(58, 760), fill=col(INK))
    d.text((GX0, 140), 'Generated test footage with the shake, glare and distractions of filming a meter by hand.', font=font(29, 400), fill=col(MUTED))
    for i, (_, label, truth, res) in enumerate(GRID):
        x = GX0 + (i % 3) * (TW + 28)
        y = GY0 + (i // 3) * (TH + 100)
        tile = grid_tile(i)
        if tile:
            c.paste(tile, (x, y), TILE_MASK)
        d.text((x, y + TH + 12), label, font=font(27, 650), fill=INK)
        good = GREEN
        line = f'{truth} real, {res}' if truth else res
        d.text((x, y + TH + 48), line, font=font(25, 500), fill=good)
    return c


def qr_img(size):
    q = cv2.QRCodeEncoder.create().encode('https://blamy11-z.github.io/blink/')
    q = cv2.resize(q, (size, size), interpolation=cv2.INTER_NEAREST)
    im = Image.fromarray(q).convert('RGB')
    arr = np.array(im)
    arr[arr[:, :, 0] > 128] = WARM
    arr[arr[:, :, 0] <= 128] = BG
    return Image.fromarray(arr)


QR = qr_img(230)


def outro_scene(s, sec_start):
    c = hero_frame(s + 20).convert('RGBA')
    c.alpha_composite(SHADE)
    c.alpha_composite(BOTTOM)
    d = ImageDraw.Draw(c)
    k = fade_in(s, sec_start + 0.2, 0.7)
    col = lambda rgb: tuple(round(20 + (rgb[i] - 20) * k) for i in range(3))
    x = 150
    d.ellipse((x, 222, x + 34, 256), fill=LED)
    d.text((x + 56, 196), 'Blink', font=font(84, 780), fill=col(INK))
    y = text_block(d, x, 330, "Find what's using power while you sleep.", font(72, 760), col(INK), 820, 1.05)
    d.text((x, y + 30), 'blamy11-z.github.io/blink', font=font(44, 650), fill=col(WARM))
    d.text((x, y + 92), 'No sensors. No account. Free and open source.', font=font(32, 500), fill=col(MUTED))
    if k > 0.05:
        q = QR.copy()
        q.putalpha(round(255 * k))
        c.alpha_composite(q.convert('RGBA'), (x, y + 160))
    subtitle_bottom(d, s)
    return c


def scene(s):
    st, sec = section_at(s)
    if sec == 'intro':
        return intro_scene(s, st)
    if sec == 'robust':
        return robust_scene(s, st)
    if sec == 'outro':
        return outro_scene(s, st)
    return phone_scene(s, st, sec)


if PREVIEW:
    print('duration', round(DUR, 1), 'sections', [(round(a, 1), b) for a, b in SECTIONS])
    for t in PREVIEW:
        scene(t).convert('RGB').save(ROOT / '.scratch' / f'vid-{t:05.1f}.jpg', quality=88)
    sys.exit(0)

# ——— render ———
ff = subprocess.Popen(
    ['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
     '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', str(V / 'video.mp4')],
    stdin=subprocess.PIPE)
XF = 0.45
prev_sec = None
for i in range(NF):
    s = i / FPS
    st, sec = section_at(s)
    img = scene(s)
    # Cross-fade between sections whose layout differs.
    if s - st < XF and st > 0:
        before = section_at(st - 0.001)
        layout = lambda x: 'full' if x in ('intro', 'robust', 'outro') else 'phone'
        if layout(before[1]) != layout(sec) or sec == 'robust' or before[1] == 'robust':
            old = scene(st - 0.001)
            img = Image.blend(old.convert('RGB'), img.convert('RGB'), ease((s - st) / XF)).convert('RGBA')
    # Fade in from black, fade out to black.
    a = min(1, s / 0.6, (DUR - s) / 0.8)
    out = img.convert('RGB')
    if a < 1:
        out = Image.blend(Image.new('RGB', (W, H), (0, 0, 0)), out, max(0, a))
    ff.stdin.write(out.tobytes())
    if i % 300 == 0:
        print(f'{i}/{NF}', sec, flush=True)
ff.stdin.close()
ff.wait()

# ——— audio: narration at its spoken times ———
inputs, filters = [], []
for j, n in enumerate(NARR):
    inputs += ['-i', n['file']]
    filters.append(f'[{j}:a]adelay={round(n["s"] * 1000)}|{round(n["s"] * 1000)},aresample=48000[a{j}]')
mix = ''.join(f'[a{j}]' for j in range(len(NARR)))
filters.append(f'{mix}amix=inputs={len(NARR)}:normalize=0,apad,atrim=0:{DUR:.3f},loudnorm=I=-16:TP=-1.5[aout]')
subprocess.run(['ffmpeg', '-v', 'error', '-y', *inputs, '-filter_complex', ';'.join(filters), '-map', '[aout]', '-ar', '48000', str(V / 'voice.wav')], check=True)
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(V / 'video.mp4'), '-i', str(V / 'voice.wav'), '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', str(OUT)], check=True)
print('wrote', OUT, f'{DUR:.1f}s')
