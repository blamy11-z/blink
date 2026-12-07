"""Draw finder candidates on a video frame. python -I mark.py video t out.png '[[x,y,blinks],...]' W"""
import sys, json, cv2
video, t, out, cands, W = sys.argv[1], float(sys.argv[2]), sys.argv[3], json.loads(sys.argv[4]), int(sys.argv[5])
cap = cv2.VideoCapture(video); cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000); ok, f = cap.read()
s = f.shape[1] / W
for x, y, b in cands:
    cv2.circle(f, (int(x * s), int(y * s)), int(6 * s), (0, 255, 0), 2)
    cv2.putText(f, str(b), (int(x * s) + 12, int(y * s)), cv2.FONT_HERSHEY_SIMPLEX, 1, (0, 255, 0), 2)
cv2.imwrite(out, cv2.resize(f, (960, int(960 * f.shape[0] / f.shape[1]))))
