"""Print per-frame 'redness' peak of a video, to see LED pulse shape. Usage: python -I peek_red.py video [seconds]"""
import sys, cv2, numpy as np
cap = cv2.VideoCapture(sys.argv[1]); fps = cap.get(cv2.CAP_PROP_FPS)
limit = float(sys.argv[2]) if len(sys.argv) > 2 else 20
i = 0; out = []
while True:
    ok, f = cap.read()
    if not ok or i / fps > limit: break
    f = cv2.resize(f, (213, 120)).astype(np.int16)
    b, g, r = f[..., 0], f[..., 1], f[..., 2]
    red = r - (g + b) // 2
    out.append((i / fps, int(red.max()), int(np.percentile(red, 99.9)), int(r.max())))
    i += 1
for t, m, p, rm in out:
    print(f"{t:6.2f} {m:4d} {p:4d} {rm:4d} " + "#" * (max(0, m) // 6))
