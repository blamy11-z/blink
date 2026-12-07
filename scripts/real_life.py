"""
Hand-held meter footage, the way people really film it, for stress-testing the detector.

python -I scripts/real_life.py out.mp4 --watts 600 --imp 1000 --seconds 60 --shake normal
       [--glints] [--screen] [--shadow] [--room-light] [--pulse-ms 20] [--no-led] [--seed 1]

Shake model (at 640×480): slow wander of the whole phone (up to ±18 px normal, ±35 heavy), physiological tremor
at 8–12 Hz (±1.5 / ±3 px), rotation and zoom breathing, and every few seconds a jerk (re-gripping the phone)
with motion blur. Exposure drifts like a phone's auto-exposure. The LED pulse is short: a frame only catches the
part of it that overlaps its exposure, so short pulses are often dim or split over two frames.

Distractors: --glints (1–2 frame specular flashes at random spots on the meter, ~every 2 s), --screen (a phone
screen in the corner of the frame changing brightness at random), --shadow (someone walks past: a soft dark
band sweeps the frame), --room-light (the hallway light goes on half-way through).
"""
import argparse
import json
import math

import cv2
import numpy as np

p = argparse.ArgumentParser()
p.add_argument('out')
p.add_argument('--watts', type=float, default=600)
p.add_argument('--imp', type=float, default=1000)
p.add_argument('--seconds', type=float, default=60)
p.add_argument('--shake', choices=['none', 'mild', 'normal', 'heavy'], default='normal')
p.add_argument('--pulse-ms', type=float, default=20)
p.add_argument('--fps', type=float, default=30)
p.add_argument('--glints', action='store_true')
p.add_argument('--screen', action='store_true')
p.add_argument('--shadow', action='store_true')
p.add_argument('--room-light', action='store_true')
p.add_argument('--no-led', action='store_true', help='the LED never blinks: nothing may be locked')
p.add_argument('--seed', type=int, default=1)
p.add_argument('--led', default='430,300', help='LED position in the scene (x,y; frame is the scene minus 80 px)')
p.add_argument('--other-led', type=float, default=0, help='a second regular light, blinking every N seconds')
a = p.parse_args()

W, H = 640, 480
M = 80  # margin around the visible frame
rng = np.random.default_rng(a.seed)
LED = tuple(int(v) for v in a.led.split(','))  # in the big scene
OTHER = (230, 330)


def scene() -> np.ndarray:
    S = np.full((H + 2 * M, W + 2 * M, 3), (58, 60, 62), np.float32)
    # Cabinet wall with some texture.
    S += rng.normal(0, 4, S.shape).astype(np.float32)
    S = np.clip(cv2.GaussianBlur(S, (0, 0), 3), 0, 255).astype(np.uint8)
    x0, y0, x1, y1 = 150, 50, 650, 560
    cv2.rectangle(S, (x0, y0), (x1, y1), (196, 200, 203), -1)
    cv2.rectangle(S, (x0, y0), (x1, y1), (150, 155, 158), 4)
    cv2.rectangle(S, (200, 100), (600, 210), (128, 152, 140), -1)
    cv2.putText(S, '0042137', (220, 185), cv2.FONT_HERSHEY_SIMPLEX, 2.2, (40, 52, 36), 5)
    cv2.putText(S, 'kWh', (530, 195), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (40, 52, 36), 2)
    for k, line in enumerate(['1-phase static meter', '230V 50Hz 5(60)A  Cl.1', 'No. 04981933']):
        cv2.putText(S, line, (200, 260 + 28 * k), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (70, 70, 70), 1, cv2.LINE_AA)
    cv2.putText(S, f'{int(a.imp)} imp/kWh', (375, 345), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (60, 60, 60), 1, cv2.LINE_AA)
    cv2.circle(S, LED, 9, (30, 26, 44), -1)
    if a.other_led:
        cv2.circle(S, OTHER, 8, (30, 26, 44), -1)
    # Barcode: lots of hard edges (shake turns edges into "changes").
    for k in range(40):
        w = int(rng.integers(1, 4))
        cv2.rectangle(S, (200 + k * 6, 420), (200 + k * 6 + w, 470), (30, 30, 30), -1)
    # Screws with specular highlights, a glossy cover edge.
    for sx, sy in ((175, 75), (625, 75), (175, 535), (625, 535)):
        cv2.circle(S, (sx, sy), 12, (150, 150, 150), -1)
        cv2.circle(S, (sx - 3, sy - 3), 3, (250, 250, 250), -1)
    cv2.line(S, (155, 380), (645, 380), (235, 238, 240), 2)
    return S.astype(np.float32)


BASE = scene()
dt_led = 3_600_000 / (a.imp * a.watts)
pulse = a.pulse_ms / 1000
exposure = 1 / a.fps * 0.8
n = int(round(a.seconds * a.fps))

amp = {'none': (0, 0, 0, 0), 'mild': (8, 0.8, 0.4, 0.01), 'normal': (18, 1.5, 1.0, 0.02), 'heavy': (35, 3, 2.0, 0.04)}[a.shake]
wander, tremor, rot_deg, zoom = amp
# Smooth random wander: sum of a few slow sines with random phases.
ph = rng.uniform(0, 2 * math.pi, 12)
fr = rng.uniform(0.05, 0.35, 12)
jerks = []
if a.shake != 'none':
    t = rng.uniform(2, 6)
    while t < a.seconds:
        jerks.append((t, rng.normal(0, wander * 0.7, 2)))
        t += rng.uniform(3, 9)

glints = []
if a.glints:
    t = rng.uniform(0.5, 2)
    while t < a.seconds:
        glints.append((t, (int(rng.uniform(170, 630)), int(rng.uniform(70, 540))), int(rng.integers(1, 3))))
        t += rng.uniform(0.8, 3)

screen_levels = rng.uniform(0.2, 1, int(a.seconds * 3) + 2)

out = cv2.VideoWriter(a.out, cv2.VideoWriter_fourcc(*'mp4v'), a.fps, (W, H))
blinks = []
prev = None
for i in range(n):
    t = i / a.fps
    img = BASE.copy()
    # LED: light the part of the pulse that overlaps this frame's exposure.
    if not a.no_led:
        k = math.floor(t / dt_led)
        on = 0.0
        for kk in (k - 1, k, k + 1):
            start = kk * dt_led + 0.37
            ov = max(0.0, min(t + exposure, start + pulse) - max(t, start))
            on += ov / min(pulse, exposure)
            if 0 <= start < a.seconds and start not in blinks:
                blinks.append(start)
        on = min(on, 1.0)
        if on > 0:
            glow = np.zeros_like(img)
            cv2.circle(glow, LED, 22, (50, 60, 255), -1)
            glow = cv2.GaussianBlur(glow, (0, 0), 8)
            img += glow * on
            cv2.circle(img, LED, 8, (120 * on + 30, 150 * on + 26, 255 * on + 44 * (1 - on)), -1)
    if a.other_led and (t % a.other_led) < 0.05:
        g = np.zeros_like(img)
        cv2.circle(g, OTHER, 18, (40, 255, 60), -1)
        img += cv2.GaussianBlur(g, (0, 0), 6)
    for gt, (gx, gy), dur in glints:
        if gt <= t < gt + dur / a.fps:
            g = np.zeros_like(img)
            cv2.circle(g, (gx, gy), 6, (255, 255, 255), -1)
            img += cv2.GaussianBlur(g, (0, 0), 3) * 1.4
    if a.room_light and t > a.seconds / 2:
        img = img * 1.35 + 18
    img = np.clip(img, 0, 255)

    # Camera pose.
    dx = sum(math.sin(2 * math.pi * fr[j] * t + ph[j]) for j in range(6)) / 3 * wander
    dy = sum(math.sin(2 * math.pi * fr[j + 6] * t + ph[j + 6]) for j in range(6)) / 3 * wander
    dx += tremor * math.sin(2 * math.pi * 9.3 * t + ph[0]) + tremor * 0.6 * math.sin(2 * math.pi * 11.7 * t)
    dy += tremor * math.cos(2 * math.pi * 8.6 * t + ph[1]) + tremor * 0.5 * math.sin(2 * math.pi * 12.4 * t)
    blur = 0
    for jt, (jx, jy) in jerks:
        if t >= jt:
            s = min(1.0, (t - jt) / 0.12)
            dx += jx * s
            dy += jy * s
            if s < 1:
                blur = max(blur, int(abs(jx) / 3) + 1)
    rot = rot_deg * math.sin(2 * math.pi * 0.13 * t + ph[2])
    sc = 1 + zoom * math.sin(2 * math.pi * 0.09 * t + ph[3])
    R = cv2.getRotationMatrix2D((W / 2 + M, H / 2 + M), rot, sc)
    R[0, 2] += -M - dx
    R[1, 2] += -M - dy
    frame = cv2.warpAffine(img, R, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
    if blur:
        kern = np.zeros((1, blur * 2 + 1), np.float32)
        kern[0, :] = 1 / (blur * 2 + 1)
        frame = cv2.filter2D(frame, -1, kern)

    # Things in front of the meter (not attached to it).
    if a.screen:
        lvl = screen_levels[int(t * 3)]
        cv2.rectangle(frame, (500, 330), (640, 480), (230 * lvl, 200 * lvl, 170 * lvl), -1)
    if a.shadow:
        c = (t % 20) / 3  # every 20 s, a 3 s pass
        if c < 1:
            xs = np.arange(W)
            band = np.exp(-(((xs - (c * (W + 400) - 200)) / 130) ** 2))
            frame *= (1 - 0.55 * band)[None, :, None]

    # Auto-exposure drift, sensor noise.
    gain = 1 + 0.08 * math.sin(2 * math.pi * 0.07 * t + ph[4])
    frame = frame * gain + rng.normal(0, 3.5, frame.shape)
    out.write(np.clip(frame, 0, 255).astype(np.uint8))
out.release()
blinks = sorted(b for b in blinks if b < a.seconds)
true_w = a.watts if not a.no_led else 0
print(json.dumps({'file': a.out, 'watts': true_w, 'interval': round(dt_led, 3), 'blinks': len(blinks)}))
