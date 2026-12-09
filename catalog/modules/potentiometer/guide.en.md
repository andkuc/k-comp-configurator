---
docQuality: reviewed
friendlyName: Rotary Potentiometer
subtitle: 10 kΩ Linear Analog Voltage Divider
maxReason: Up to 3 rotary potentiometers (limited by free ADC channels).
howToConnect: Connect outer pins to VCC (matching MCU voltage) and GND, and the center wiper (SIG) to an analog ADC pin.
summary: 10 kΩ linear rotary knob acting as a continuous voltage divider from 0 V up to VCC.
ideas:
  - LED dimmer
  - Servo angle dial
  - Threshold adjuster
flowDir: in
flow:
  - Knob Angle
  - 10 kΩ Voltage Divider
  - 0..VCC Analog
  - MCU ADC
flowNote: Always power VCC from the board's logic voltage (3.3 V on ESP32-S3, 5 V on ATmega328P).
hardwarePitfalls:
  - critical: Match VCC to the MCU logic voltage (3.3V on ESP32-S3, 5V on ATmega328P) so wiper voltage never exceeds ADC max.
  - tip: On ESP32-S3, prefer ADC1 pins (GPIO1–GPIO10) so readings keep working when Wi-Fi is active.
  - tip: Apply a moving average or EMA filter if ADC readings jitter by ±2–4 counts.
---

A rotary potentiometer is a variable voltage divider: a sliding wiper travels along a 10 kΩ resistive track connected between VCC and GND, producing a continuous analog voltage from 0 V to VCC that the MCU's ADC digitizes into a numeric value.
