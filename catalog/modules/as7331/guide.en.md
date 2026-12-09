---
docQuality: reviewed
friendlyName: UV Light Sensor
subtitle: UV-A, UV-B & UV-C Spectral Sensor
maxReason: Default I²C address 0x74.
howToConnect: Connect VCC, GND, SCL, and SDA to any K-Comp I²C header (H1–H3). Leave REA unconnected.
summary: "The AS7331 is a high-precision digital sensor designed to measure Ultraviolet (UV) radiation. It splits the light it sees into the three main UV bands: UV-A (blacklight/aging), UV-B (sunburn), and UV-C (germicidal/sterilization), giving you scientific-grade measurements of light intensity."
ideas:
  - Sunscreen / sunglasses UV blocker tester
  - Outdoor UV-index warning badge
  - UV flashlight detector
flowDir: in
flow:
  - UV Light
  - Optical Filter
  - Photodiode
  - ADC
  - I2C Data
  - MCU
flowNote: Three dedicated optical UV filters separate UV-A, UV-B, and UV-C into calibrated digital irradiance readings.
hardwarePitfalls:
  - tip: Window glass acts like a brick wall for UV radiation, blocking nearly 100% of UV-B and UV-C indoors.
  - warning: In direct sunlight, intense visible light can bleed through the optical filter and produce ~10 µW/cm² spectral leakage on UV-C.
---

Inside the chip are microscopic optical filters made of specially colored glass. These filters block out visible light and only let specific UV wavelengths pass through to a tiny photodiode.

- **Irradiance:** It measures the **absolute intensity** of the UV light hitting it in microWatts per square centimeter (`µW/cm²`).
- **Digital Precision:** It processes the tiny electrical charges built up on the photodiodes internally using a high-resolution ADC, converting them into a stable digital signal.
