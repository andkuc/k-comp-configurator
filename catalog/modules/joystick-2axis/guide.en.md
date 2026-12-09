---
docQuality: reviewed
friendlyName: 2-Axis Joystick
subtitle: Dual Analog Potentiometer + Push Switch
maxReason: Each joystick consumes 2 analog ADC channels (VRX + VRY) plus an optional digital switch pin.
howToConnect: Wire GND, VCC (matching board voltage), VRX and VRY to two ADC pins, and optionally SW to a digital pin.
summary: Spring-centered dual-axis analog thumbstick (two 10 kΩ potentiometers) with an optional center click switch.
ideas:
  - Robot remote control
  - Pan/tilt servo aim
  - OLED menu navigation
flowDir: in
flow:
  - Stick Tilt X/Y
  - Dual 10 kΩ Pots
  - 2× Analog ADC
  - MCU
flowNote: Uses 2 ADC channels (VRX, VRY) + optional digital SW pin; match VCC to board logic voltage.
hardwarePitfalls:
  - warning: Supply VCC with the board logic level (3.3V on ESP32-S3, 5V on ATmega328P) and add a small center deadzone in code.
  - tip: Resting center ADC reading drifts slightly (~512 on 10-bit, ~2048 on 12-bit) — always apply a ±5% deadzone.
  - tip: Implement a ±5% center deadzone so tiny spring tolerances do not cause unintended drift.
---

A 2-axis thumbstick couples two orthogonal 10 kΩ potentiometers (VRX and VRY) to a spring-centered gimbal plus an optional push switch (SW). Deflecting the stick shifts both wiper voltages away from mid-rail (~VCC/2).
