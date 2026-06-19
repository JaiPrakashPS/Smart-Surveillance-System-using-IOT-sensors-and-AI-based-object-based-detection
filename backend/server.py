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

# ─── Frame storage ────────────────────────────────────────────────────────────
latest_frame = None
frame_lock   = threading.Lock()

# ─── Helpers ──────────────────────────────────────────────────────────────────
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

# ─── MJPEG generator for local webcam ────────────────────────────────────────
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


# ─── ESP32-CAM aware proxy ────────────────────────────────────────────────────
@app.route("/proxy_stream")
def proxy_stream():
    import socket
    from urllib.parse import urlparse
    import urllib.request

    target = request.args.get('url', '')
    if not target:
        return "Missing ?url=", 400

    print(f"\n[proxy] ── NEW REQUEST ──────────────────────")
    print(f"[proxy] Target URL : {target}")
    print(f"[proxy] Client IP  : {request.remote_addr}")

    is_snapshot = any(target.lower().endswith(ext) for ext in ['.jpg', '.jpeg', '.png', '.bmp'])
    print(f"[proxy] Mode       : {'SNAPSHOT POLL' if is_snapshot else 'STREAM PASSTHROUGH'}")

    parsed = urlparse(target)
    host   = parsed.hostname
    port   = parsed.port or 80
    path   = parsed.path or '/'
    if parsed.query:
        path += '?' + parsed.query

    # ── FIX: Use raw socket reachability check so ESP32-CAM's missing
    #    HTTP status line doesn't trigger a 502 from urlopen. ──────────────────
    print(f"[proxy] Raw-socket reachability check: {host}:{port}{path}")
    try:
        sock = socket.create_connection((host, port), timeout=5)
        sock.sendall(
            f"GET {path} HTTP/1.0\r\nHost: {host}\r\nUser-Agent: Mozilla/5.0\r\n\r\n"
            .encode()
        )
        peek = sock.recv(256)
        sock.close()
        if peek:
            print(f"[proxy] Reachable! First bytes: {peek[:80]}")
        else:
            print(f"[proxy] Connected but empty response — aborting")
            return f"Empty response from {target}", 502
    except Exception as e:
        print(f"[proxy] UNREACHABLE — {type(e).__name__}: {e}")
        return f"Cannot reach {target}: {e}", 502

    # ── Snapshot mode (shot.jpg style) ────────────────────────────────────────
    def generate_snapshot():
        frame_count = 0
        while True:
            try:
                url_with_bust = target + ('&' if '?' in target else '?') + f'_t={int(time.time()*1000)}'
                req = urllib.request.Request(url_with_bust, headers={'User-Agent': 'Mozilla/5.0'})
                with urllib.request.urlopen(req, timeout=5) as resp:
                    data = resp.read()
                    frame_count += 1
                    if frame_count % 30 == 1:
                        print(f"[proxy/snapshot] frame={frame_count} size={len(data)}B")
                yield (b'--frame\r\nContent-Type: image/jpeg\r\n\r\n' + data + b'\r\n')
            except Exception as e:
                print(f"[proxy/snapshot] fetch error frame={frame_count}: {e}")
                time.sleep(1)
            time.sleep(0.1)

    # ── FIX: Stream mode uses raw socket so ESP32-CAM works without
    #    a proper HTTP status line. Reconnects automatically on drop. ──────────
    def generate_stream():
        print(f"[proxy/stream] Raw-socket passthrough to {host}:{port}{path}")
        total = 0
        while True:
            try:
                sock = socket.create_connection((host, port), timeout=10)
                sock.sendall(
                    f"GET {path} HTTP/1.0\r\nHost: {host}\r\nUser-Agent: Mozilla/5.0\r\n\r\n"
                    .encode()
                )
                print(f"[proxy/stream] Connected.")
                while True:
                    chunk = sock.recv(4096)
                    if not chunk:
                        print(f"[proxy/stream] Stream ended. Total={total}B")
                        break
                    total += len(chunk)
                    if total % (1024 * 50) < 4096:
                        print(f"[proxy/stream] {total // 1024}KB streamed")
                    yield chunk
                sock.close()
            except Exception as e:
                print(f"[proxy/stream] error after {total}B: {type(e).__name__}: {e}")
                time.sleep(2)

    generator = generate_snapshot() if is_snapshot else generate_stream()
    return Response(
        generator,
        mimetype='multipart/x-mixed-replace; boundary=frame',
        headers={'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache'}
    )


# ─── Port scanner — ESP32-CAM aware ──────────────────────────────────────────
@app.route("/api/scan")
def api_scan():
    import socket

    ip = request.args.get('ip', '')
    if not ip:
        return jsonify({"error": "Missing ?ip="}), 400

    # ── FIX: Added ESP32-CAM default ports (80 and 81 /stream) ───────────────
    PORTS_PATHS = [
        (80,   '/stream'),   # ESP32-CAM CameraWebServer — most common
        (81,   '/stream'),   # ESP32-CAM alternate
        (80,   '/'),         # ESP32-CAM web UI
        (81,   '/'),
        (8080, '/video'),
        (8080, '/shot.jpg'),
        (8080, '/'),
        (5000, '/video_feed'),
        (4747, '/video'),
        (8554, '/'),
        (8000, '/'),
        (9000, '/'),
        (1935, '/'),
    ]

    print(f"\n[scan] Scanning {ip}…")
    results = []

    for port, path in PORTS_PATHS:
        url = f"http://{ip}:{port}{path}"
        try:
            # ── FIX: Raw socket so ESP32-CAM missing status line doesn't crash
            sock = socket.create_connection((ip, port), timeout=2)
            sock.sendall(
                f"GET {path} HTTP/1.0\r\nHost: {ip}\r\nUser-Agent: Mozilla/5.0\r\n\r\n"
                .encode()
            )
            data = sock.recv(512)
            sock.close()

            if not data:
                results.append({"url": url, "status": 0, "content_type": "", "reachable": False, "error": "empty"})
                continue

            first_line = data.split(b'\r\n')[0].decode(errors='replace')
            if first_line.startswith('HTTP'):
                try:
                    status = int(first_line.split()[1])
                except Exception:
                    status = 200
            else:
                # ESP32-CAM sends raw MJPEG with no status — treat as 200
                status = 200

            ct_lines = [l for l in data.decode(errors='replace').split('\r\n') if 'Content-Type' in l]
            ct = ct_lines[0].split(':', 1)[1].strip() if ct_lines else 'unknown'

            print(f"[scan]   {url}  ->  {status}  {ct}")
            results.append({"url": url, "status": status, "content_type": ct, "reachable": True})

        except Exception as e:
            print(f"[scan]   {url}  ->  {type(e).__name__}: {e}")
            results.append({"url": url, "status": 0, "content_type": "", "reachable": False, "error": str(e)})

    reachable = [r for r in results if r["reachable"]]
    print(f"[scan] Done. {len(reachable)}/{len(results)} reachable.")
    return jsonify({"ip": ip, "results": results, "reachable_count": len(reachable)})


# ─── History & status ─────────────────────────────────────────────────────────
@app.route("/api/history")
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


if __name__ == "__main__":
    t = threading.Thread(target=run_detection, daemon=True)
    t.start()
    print("[server] http://0.0.0.0:5000")
    print("[stream] http://localhost:5000/video_feed")
    print("[esp32]  Try:  http://<your-esp32-ip>:81/stream")
    socketio.run(app, host="0.0.0.0", port=5000, debug=False)