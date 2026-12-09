---
docQuality: reviewed
friendlyName: Ultrasonic Distance (HC-SR04)
subtitle: 40 kHz Echo Time-of-Flight Ranging (2–400 cm)
maxReason: Up to 2 standalone HC-SR04 sensors (trigger sequentially ≥ 60 ms apart to avoid acoustic crosstalk).
howToConnect: Connect VCC (5V), GND, TRIG, and ECHO (use a voltage divider on ECHO when connecting to a 3.3V MCU).
summary: Sends a 40 kHz ultrasonic burst and measures echo round-trip time to compute distance (2–400 cm).
ideas:
  - Parking aid
  - Water tank level
  - Obstacle-avoiding robot
flowDir: in
flow:
  - 10 µs TRIG
  - 40 kHz Burst → Object
  - Echo → ECHO Pulse
  - MCU Time-of-Flight
flowNote: "5 V sensor: on 3.3 V boards (ESP32-S3) protect the ECHO input with a 1 kΩ / 2 kΩ resistor voltage divider (or use HC-SR04P)."
hardwarePitfalls:
  - critical: Classic HC-SR04 outputs 5V on ECHO — on 3.3V boards (ESP32-S3), use a 1 kΩ / 2 kΩ resistor divider on ECHO (or use the 3.3V HC-SR04P variant).
  - tip: Wait at least 60 ms between measurements so room echoes fade out before the next ping.
  - tip: Always pass a timeout (~30000 µs) to pulseIn() so missing echoes never stall your program for a full second.
---

Upon receiving a 10 µs pulse on TRIG, the HC-SR04 emits an 8-cycle 40 kHz ultrasonic burst from transmitter T and pulls ECHO HIGH until the reflected sound wave hits receiver R. Distance follows directly from the speed of sound (~343 m/s): distance_cm = echo_us × 0.0343 / 2.
