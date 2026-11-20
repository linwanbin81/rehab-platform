"""Optional research utility; requires Python + opencv-python, not needed to run the app."""
from pathlib import Path
import json
import hashlib
import cv2

root = Path(__file__).resolve().parents[2]
profiles = json.loads((root / "shared/demonstrations.json").read_text(encoding="utf-8"))
for code, stop in [("assisted_abduction", 23), ("supported_elbow", 13.2)]:
    source = root / "mp4" / profiles[code]["sourceFile"]
    if hashlib.sha256(source.read_bytes()).hexdigest() != profiles[code]["sha256"]:
        raise ValueError("Source digest mismatch: " + code)
    output = root / ".runtime/video-review/reference-frames" / code
    output.mkdir(parents=True, exist_ok=True)
    capture = cv2.VideoCapture(str(source))
    if not capture.isOpened():
        raise ValueError("Cannot decode " + str(source))
    try:
        for index in range(1, round(stop * 5) + 1):
            capture.set(cv2.CAP_PROP_POS_MSEC, index * 200)
            ok, frame = capture.read()
            if not ok or not cv2.imwrite(str(output / f"{index}.jpg"), frame):
                raise ValueError(f"Cannot decode reference frame {code}/{index}")
    finally:
        capture.release()
    print(code, "decoded frames", round(stop * 5))
