---
docQuality: reviewed
friendlyName: Light Spectrum Sensor
subtitle: 14-Channel Spectral Sensor (380–1000nm)
maxReason: Fixed I²C address 0x39.
howToConnect: Connect VIN, GND, SCL, and SDA to any K-Comp I²C header (H1–H3).
summary: The AS7343 Spectral Sensor is a light and color sensor. Unlike a camera that only sees Red, Green, and Blue, it can detect 14 specific wavelengths of light, ranging from invisible Ultraviolet (UV) to Near-Infrared (NIR). It is used to analyze the physical "fingerprint" of the light bouncing off an object.
ideas:
  - Plant health / leaf analyzer
  - Drink or candy color sorter
  - LED light-bulb spectrum tester
flowDir: in
flow:
  - Light
  - Optical Filters
  - Photodiodes
  - I2C Bus
  - MCU
flowNote: 18-channel Auto-SMUX reads 11 visible bands (405–745 nm), clear light, and 855 nm NIR.
hardwarePitfalls:
  - warning: Holding a glossy object directly against the lens reflects the white LED straight back and blinds the sensor; hold objects at a slight angle 2–3 cm away.
  - warning: The AS7343 has a fixed I2C address of 0x39; only one unit can sit directly on the same I2C bus.
---

The sensor contains a grid of photodiodes. Over these diodes are optical filters (like tiny glass windows) that only let very specific colors of light pass through.

- **Auto-Multiplexing:** Because it has many "windows," the chip has to quickly switch its internal wiring back and forth to read all the colors.
- **The Flashlight:** The board also includes a bright white LED. By shining this pure white light onto an object and measuring what bounces back, you can figure out the object's color.
