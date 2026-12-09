---
docQuality: reviewed
friendlyName: Gesture Sensor
subtitle: 9-Way Hand Gesture Recognition
maxReason: Fixed I²C address 0x73.
howToConnect: Connect VCC, GND, SCL, and SDA to any K-Comp I²C header (H1–H3). Leave INT unconnected.
summary: The PAJ7620U2 is an optical sensor that recognizes nine 3D hand gestures over the K-Comp I²C bus. It detects Up, Down, Left, Right, Forward, Backward, Clockwise, Counter-Clockwise, and Wave motions without physical contact.
ideas:
  - Touchless Snake or Pong controller
  - Swipe-controlled music / presentation clicker
  - Magic wave door lock
flowDir: in
flow:
  - Hand Movement
  - IR LED & Optical Array
  - Gesture DSP
  - I2C Bus
  - MCU
flowNote: An integrated IR LED and optical CMOS array track 9 hand gestures at up to 240 fps.
hardwarePitfalls:
  - tip: Keep hand gestures 5 to 15 cm above the lens inside the 60° field of view for reliable tracking.
  - warning: Strong direct sunlight or external infrared lamps can saturate the optical CMOS array and cause missed gestures.
---

The module combines an integrated **infrared LED** with an **optical CMOS array** to track hand movement. An internal **Digital Signal Processor (DSP)** analyzes reflected infrared light at up to `240 fps`.
