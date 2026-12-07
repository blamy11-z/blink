"""Brightness trace at a spot (160-wide coords): python -I led_trace.py video from secs x y [W=160]"""
import sys, cv2, numpy as np
v, t0, secs, x, y = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4]), float(sys.argv[5])
W = int(sys.argv[6]) if len(sys.argv) > 6 else 160
cap = cv2.VideoCapture(v); fps = cap.get(cv2.CAP_PROP_FPS); cap.set(cv2.CAP_PROP_POS_MSEC, t0 * 1000)
i = 0
while i < secs * fps:
    ok, f = cap.read()
    if not ok: break
    s = f.shape[1] / W
    X, Y, R = int(x * s), int(y * s), int(4 * s)
    patch = f[max(0, Y - R):Y + R, max(0, X - R):X + R].astype(np.float32)
    g = patch[..., 2] * 0.6 + patch[..., 1] * 0.25 + patch[..., 0] * 0.15
    m = float(np.percentile(g, 98)); red = float((patch[..., 2] - (patch[..., 1] + patch[..., 0]) / 2).max())
    print(f"{t0 + i / fps:6.2f} {m:5.0f} {red:5.0f} " + '#' * int(max(0, red) / 5))
    i += 1
