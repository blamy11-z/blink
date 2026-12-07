"""
Fake camera footage of a meter for end-to-end tests (Chrome --use-file-for-fake-video-capture).

python -I scripts/fake_meter.py out.mjpeg --watts 1200 --imp 1000 --seconds 30 [--second-led 500] [--pulse-ms 30]

The clip loops in Chrome, so pick seconds as a whole number of blink intervals. Writes MJPEG (concatenated
JPEG frames) at 30 fps, 480×360, with grain, slight hand shake and a dim reflection that never blinks.
"""
import argparse
import math

import cv2
import numpy as np

p = argparse.ArgumentParser()
p.add_argument('out')
p.add_argument('--watts', type=float, default=1200)
p.add_argument('--imp', type=float, default=1000)
p.add_argument('--seconds', type=float, default=30)
p.add_argument('--second-led', type=float, default=0, help='watts for a second blinking LED (kvarh)')
p.add_argument('--pulse-ms', type=float, default=30)
p.add_argument('--fps', type=int, default=30)
a = p.parse_args()

W, H = 480, 360
rng = np.random.default_rng(3)


def scene() -> np.ndarray:
    img = np.full((H + 40, W + 40, 3), (52, 55, 58), np.uint8)
    cv2.rectangle(img, (60, 20), (420, 380), (196, 202, 206), -1)
    cv2.rectangle(img, (60, 20), (420, 380), (160, 166, 170), 3)
    cv2.rectangle(img, (95, 60), (385, 140), (135, 160, 150), -1)
    cv2.putText(img, '042137', (115, 122), cv2.FONT_HERSHEY_SIMPLEX, 1.9, (40, 52, 36), 4)
    cv2.putText(img, 'kWh', (330, 128), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (40, 52, 36), 2)
    cv2.putText(img, '230V 50Hz  5(60)A', (95, 185), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (70, 70, 70), 1)
    cv2.putText(img, f'{int(a.imp)} imp/kWh', (250, 285), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (60, 60, 60), 1)
    cv2.circle(img, (300, 250), 8, (25, 22, 40), -1)
    if a.second_led:
        cv2.putText(img, 'kvarh', (140, 285), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (60, 60, 60), 1)
        cv2.circle(img, (165, 250), 8, (25, 22, 40), -1)
    # A screw with a soft highlight (steady: must never count as a light).
    cv2.circle(img, (390, 350), 11, (150, 150, 150), -1)
    cv2.circle(img, (387, 347), 3, (245, 245, 245), -1)
    return img


base = scene()
dt_main = 3_600_000 / (a.imp * a.watts)
dt_2 = 3_600_000 / (a.imp * a.second_led) if a.second_led else 0
pulse = a.pulse_ms / 1000
n = int(round(a.seconds * a.fps))
with open(a.out, 'wb') as f:
    for i in range(n):
        t = i / a.fps
        img = base.copy()
        on1 = (t % dt_main) < max(pulse, 1 / a.fps)
        on2 = bool(dt_2) and ((t + 0.4) % dt_2) < max(pulse, 1 / a.fps)
        for on, x in ((on1, 300), (on2, 165)):
            if on:
                glow = np.zeros_like(img, np.float32)
                cv2.circle(glow, (x, 250), 16, (60, 70, 255), -1)
                glow = cv2.GaussianBlur(glow, (0, 0), 6)
                img = np.clip(img.astype(np.float32) + glow, 0, 255).astype(np.uint8)
                cv2.circle(img, (x, 250), 7, (120, 140, 255), -1)
        sx = int(round(20 + math.sin(t * 1.9) * 2))
        sy = int(round(20 + math.cos(t * 1.4) * 2))
        frame = img[sy : sy + H, sx : sx + W].astype(np.int16)
        frame += rng.normal(0, 3, frame.shape).astype(np.int16)
        ok, jpg = cv2.imencode('.jpg', np.clip(frame, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 85])
        f.write(jpg.tobytes())
print(f'{a.out}: {n} frames, blink every {dt_main:.3f} s')
