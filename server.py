"""
Smart Surveillance System - Backend Server
pip install flask flask-socketio flask-cors ultralytics opencv-python
python server.py
"""

from flask import Flask, jsonify, Response, request
from flask_socketio import SocketIO, emit
from flask_cors import CORS
import threading
import time
import cv2
from datetime import datetime
from ultralytics import YOLO

app = Flask(__name__)
CORS(app, origins="*")
socketio = SocketIO(app, cors_allowed_origins="*")

# ─── YOLO model ───────────────────────────────────────────────────────────────
model = YOLO("yolov8n.pt")

HUMAN_CLASSES   = {0}
ANIMAL_CLASSES  = {14,15,16,17,18,19,20,21,22,23}
VEHICLE_CLASSES = {2, 3, 5, 7}

detection_history = []

# ─── Frame storage (defined BEFORE run_detection) ────────────────────────────
latest_frame = None
frame_lock   = threading.Lock()

# ─── Helpers ─────────────────────────────────────────────────────────────────
def classify(class_id):
    if class_id in HUMAN_CLASSES:   return "Human"
    if class_id in ANIMAL_CLASSES:  return "Animal"
    if class_id in VEHICLE_CLASSES: return "Vehicle"
    return None

def build_event(label, confidence, frame_id):
    return {
        "id":         f"{frame_id}-{label}-{int(time.time()*1000)}",
        "type":       label,
        "confidence": round(confidence * 100, 1),
        "timestamp":  datetime.now().isoformat(),
        "camera":     "CAM-01",
    }

# ─── Detection loop ───────────────────────────────────────────────────────────
def run_detection():
    global latest_frame
    cap = cv2.VideoCapture(0)
    frame_id = 0

    while True:
        ret, frame = cap.read()
        if not ret:
            time.sleep(0.5)
            continue

        _, jpeg = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 75])
        with frame_lock:
            latest_frame = jpeg.tobytes()

        results    = model(frame, verbose=False)[0]
        seen_types = set()

        for box in results.boxes:
            cls_id     = int(box.cls[0])
            confidence = float(box.conf[0])
            label      = classify(cls_id)

            if label and label not in seen_types and confidence > 0.45:
                seen_types.add(label)
                event = build_event(label, confidence, frame_id)
                detection_history.append(event)
                if len(detection_history) > 200:
                    detection_history.pop(0)
                socketio.emit("detection", event)
                print(f"[{event['timestamp']}] {label} ({event['confidence']}%)")

        frame_id += 1
        time.sleep(0.05)

# ─── MJPEG from local webcam ──────────────────────────────────────────────────
def mjpeg_generator():
    while True:
        with frame_lock:
            frame = latest_frame
        if frame is None:
            time.sleep(0.05)
            continue
        yield (b'--frame\r\nContent-Type: image/jpeg\r\n\r\n' + frame + b'\r\n')
        time.sleep(0.04)

@app.route("/video_feed")
def video_feed():
    return Response(mjpeg_generator(), mimetype='multipart/x-mixed-replace; boundary=frame')

# ─── Proxy stream (handles both MJPEG and snapshot jpg URLs) ─────────────────
@app.route("/proxy_stream")
def proxy_stream():
    import urllib.request
    import urllib.error

    target = request.args.get('url', '')
    if not target:
        return "Missing ?url=", 400

    print(f"[proxy] Request for: {target}")

    is_snapshot = any(target.lower().split('?')[0].endswith(ext)
                      for ext in ['.jpg', '.jpeg', '.png', '.bmp'])
    print(f"[proxy] Mode: {'SNAPSHOT' if is_snapshot else 'STREAM'}")

    def generate_snapshot():
        """Poll a JPEG snapshot repeatedly and wrap as MJPEG — never blocks."""
        frame_count = 0
        consecutive_errors = 0
        while True:
            try:
                bust = ('&' if '?' in target else '?') + f'_t={int(time.time()*1000)}'
                req  = urllib.request.Request(
                    target + bust,
                    headers={'User-Agent': 'Mozilla/5.0'}
                )
                with urllib.request.urlopen(req, timeout=4) as resp:
                    data = resp.read()
                    frame_count     += 1
                    consecutive_errors = 0
                    if frame_count % 50 == 1:
                        print(f"[proxy/snapshot] frame={frame_count} size={len(data)}B")
                yield (b'--frame\r\nContent-Type: image/jpeg\r\n\r\n' + data + b'\r\n')
                time.sleep(0.1)   # ~10 fps
            except Exception as e:
                consecutive_errors += 1
                print(f"[proxy/snapshot] error #{consecutive_errors}: {e}")
                if consecutive_errors >= 5:
                    print("[proxy/snapshot] too many errors, giving up")
                    break
                time.sleep(1)

    def generate_stream():
        """Pass through a native MJPEG stream byte-for-byte."""
        print(f"[proxy/stream] Connecting to {target}")
        try:
            req = urllib.request.Request(target, headers={'User-Agent': 'Mozilla/5.0'})
            with urllib.request.urlopen(req, timeout=10) as resp:
                ct = resp.headers.get('Content-Type', '?')
                print(f"[proxy/stream] Connected! Content-Type={ct}")
                total = 0
                while True:
                    chunk = resp.read(8192)
                    if not chunk:
                        break
                    total += len(chunk)
                    yield chunk
                print(f"[proxy/stream] Ended after {total}B")
        except Exception as e:
            print(f"[proxy/stream] Error: {type(e).__name__}: {e}")

    generator = generate_snapshot() if is_snapshot else generate_stream()
    return Response(
        generator,
        mimetype='multipart/x-mixed-replace; boundary=frame',
        headers={
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-cache, no-store',
            'X-Accel-Buffering': 'no',
        }
    )

# ─── Port scanner ─────────────────────────────────────────────────────────────
@app.route("/api/scan")
def api_scan():
    import urllib.request
    import urllib.error

    ip = request.args.get('ip', '')
    if not ip:
        return jsonify({"error": "Missing ?ip="}), 400

    PORTS_PATHS = [
        (8080, '/video'),
        (8080, '/shot.jpg'),
        (8080, '/'),
        (5000, '/video_feed'),
        (4747, '/video'),
        (8554, '/'),
        (80,   '/video'),
        (8000, '/'),
        (9000, '/'),
    ]

    print(f"\n[scan] Scanning {ip}...")
    results = []
    for port, path in PORTS_PATHS:
        url = f"http://{ip}:{port}{path}"
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
            with urllib.request.urlopen(req, timeout=2) as resp:
                ct = resp.headers.get('Content-Type', '?')
                print(f"[scan] OPEN {url}  status={resp.status}  ct={ct}")
                results.append({"url": url, "status": resp.status,
                                 "content_type": ct, "reachable": True})
        except urllib.error.HTTPError as e:
            print(f"[scan] HTTP {e.code} {url}")
            results.append({"url": url, "status": e.code,
                             "content_type": "", "reachable": True})
        except Exception as e:
            results.append({"url": url, "status": 0,
                             "content_type": "", "reachable": False,
                             "error": str(e)})

    reachable = [r for r in results if r["reachable"]]
    print(f"[scan] Done: {len(reachable)} open ports found")
    return jsonify({"ip": ip, "results": results, "reachable_count": len(reachable)})

# ─── REST API ─────────────────────────────────────────────────────────────────
@app.route("/api/history")          # <-- decorator was missing before, now fixed
def api_history():
    return jsonify(detection_history[-50:])

@app.route("/api/status")
def api_status():
    return jsonify({"online": True, "camera": "CAM-01", "model": "YOLOv8n"})

# ─── WebSocket ────────────────────────────────────────────────────────────────
@socketio.on("connect")
def on_connect():
    print("[ws] client connected")
    emit("history", detection_history[-20:])

@socketio.on("disconnect")
def on_disconnect():
    print("[ws] client disconnected")

# ─── Entry ────────────────────────────────────────────────────────────────────
if __name__ == "__main__":
    t = threading.Thread(target=run_detection, daemon=True)
    t.start()
    print("[server] Running on http://0.0.0.0:5000")
    print("[stream] Webcam stream: http://localhost:5000/video_feed")
    socketio.run(app, host="0.0.0.0", port=5000, debug=False)