---
docQuality: reviewed
friendlyName: Finger Heartbeat Sensor
subtitle: IR Photoplethysmograph Finger Pulse
maxReason: Single-user optical pulse sensor + single library instance.
howToConnect: Connect 5V→5V, GND→GND, and SIG → A3 (or A0 with S1-3 OFF).
summary: The KY-039 is a very primitive optical sensor used to measure heart rate. It uses a technique called Photoplethysmography (PPG). It shines a light into your skin and measures how much light bounces back or passes through.
ideas:
  - Live heartbeat waveform on Serial Plotter
  - Simple pulse blinker with Red LED
  - Calm-breathing biofeedback game
flowDir: in
flow:
  - IR LED & Finger
  - Phototransistor
  - Analog Voltage
  - ADC
  - MCU
flowNote: 20 ms chunk averaging (50 Hz rejection) and a 5-window moving filter run in software on the MCU.
hardwarePitfalls:
  - warning: Pressing your finger too hard squeezes blood out of the fingertip capillaries (blanching) and erases the pulse signal.
  - warning: The exposed phototransistor picks up ambient room light and 50 Hz lamp flicker; shield the sensor from bright overhead lamps.
---

The hardware consists of exactly two components:

- **Infrared LED**: Shines a bright, invisible light into your finger.
- **Phototransistor**: A light-sensitive receiver.

Every time your heart beats, blood rushes into the capillaries in your finger. Because blood is opaque, it temporarily blocks some of the infrared light. The phototransistor detects this microscopic dip in light, changing its analog output voltage.
