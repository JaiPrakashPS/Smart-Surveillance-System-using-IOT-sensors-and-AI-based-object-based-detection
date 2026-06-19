from ultralytics import YOLO
import cv2

# Load YOLOv8 model
model = YOLO("yolov8n.pt")

# Open camera
cap = cv2.VideoCapture(0)

while True:

    ret, frame = cap.read()

    results = model(frame)

    for r in results:
        boxes = r.boxes

        for box in boxes:

            cls_id = int(box.cls[0])
            label = model.names[cls_id]

            # Danger logic
            if label == "person":
                danger = "HIGH"

            elif label in ["car","truck","bus","motorbike"]:
                danger = "HIGH"

            elif label in ["dog","cow","horse","bear"]:
                danger = "MEDIUM"

            else:
                danger = "LOW"

            x1,y1,x2,y2 = map(int, box.xyxy[0])

            text = f"{label} | Danger: {danger}"

            cv2.rectangle(frame,(x1,y1),(x2,y2),(0,255,0),2)
            cv2.putText(frame,text,(x1,y1-10),
                        cv2.FONT_HERSHEY_SIMPLEX,
                        0.7,(0,255,0),2)

    cv2.imshow("Smart Surveillance YOLO", frame)

    if cv2.waitKey(1) == 27:
        break

cap.release()
cv2.destroyAllWindows()