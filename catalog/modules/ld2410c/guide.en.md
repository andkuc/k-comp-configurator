---
docQuality: reviewed
friendlyName: Human Presence Radar
subtitle: 24GHz mmWave Human Presence Detector
maxReason: Uses SoftwareSerial UART (one SoftwareSerial listener on ATmega328P).
shortWarn: Lower radar baud to ≤19200 for AVR SoftwareSerial.
howToConnect: Connect VCC→5V, GND→GND, and cross TX → K-Comp RX and RX → K-Comp TX.
summary: The LD2410C is a "mmWave Radar" sensor. Unlike simple motion sensors (PIR) that only see movement, this radar transmits high-frequency radio waves to detect Presence. It contains a 24 GHz radio transmitter and receiver. It can detect stationary humans by sensing the tiny chest movements while breathing.
ideas:
  - Smart desk lamp that stays on while you sit still
  - Room occupancy counter
  - Touchless wake-up screen
flowDir: in
flow:
  - Radar Waves
  - Reflection
  - LD2410C Chip
  - UART Serial
  - MCU
flowNote: 24 GHz FMCW reflections are decoded onboard and streamed continuously as binary UART frames.
hardwarePitfalls:
  - critical: Factory baud rate is 256000 (too fast for AVR SoftwareSerial); switch to 9600 baud for AVR, or restore 256000 baud to reconnect the Bluetooth app.
  - warning: 24 GHz radar passes through plastic and thin wood but is blocked by metal; supply a stable 5V rail (~80 mA).
---

- **Technology:** It uses "FMCW" (Frequency Modulated Continuous Wave) radar technology, like what is used in modern cars.
- **Beam Width:** It sees a cone of about `60°`. It cannot see through metal, but it **can see through plastic and thin wood** (so you can hide it inside a 3D-printed case!).
- **Power:** It requires `5V` and consumes `~80 mA`.
