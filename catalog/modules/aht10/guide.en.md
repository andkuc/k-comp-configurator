---
docQuality: reviewed
friendlyName: Humidity & Temp Sensor
subtitle: Temperature & Relative Humidity
maxReason: Fixed I²C address 0x38 — only one per I²C bus by default.
howToConnect: Connect VIN, GND, SCL, and SDA to any free I²C header (H1–H3) on the K-Comp.
summary: "The AHT10 is a high-precision digital sensor that measures two environmental factors: Ambient Temperature (heat) and Relative Humidity (moisture in the air). It is more accurate and reliable than older analog sensors because it processes data internally before sending it to the microcontroller."
ideas:
  - Smart classroom air-comfort monitor
  - Greenhouse humidity controller
  - Breath-humidity tester
flowDir: in
flow:
  - Environmental Air
  - AHT10 Sensor
  - ADC
  - I2C Data
  - MCU
flowNote: Internal 20-bit conversion delivers calibrated digital readings over I2C.
hardwarePitfalls:
  - warning: The AHT10 requires at least 75 ms to finish each internal measurement (driver waits 80 ms per read).
  - warning: Continuous back-to-back polling warms the chip; read only once every 2 to 5 seconds.
  - tip: Default I2C address is 0x38 (AHT10_ADDR_DEFAULT); alternate address 0x39 is available via AHT10_ADDR_ALT.
---

The sensor uses a specialized capacitive element to detect moisture and a semiconductor to measure heat.

- **Relative Humidity (RH):** It measures how much water vapor is in the air compared to the maximum amount the air could hold at that temperature (`0%` to `100%`).
- **Digital Precision:** The *AHT10* converts measurements internally into 20-bit digital values packed into a 6-byte I²C frame. Thus, the reading stays accurate even if your wires are long or near other electronics.
