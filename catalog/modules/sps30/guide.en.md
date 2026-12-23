---
docQuality: reviewed
friendlyName: Fine Dust Sensor (PM)
subtitle: Laser PM1.0 / PM2.5 / PM4 / PM10 Sensor
maxReason: Fixed I²C address 0x69 and draws ~60mA for its laser fan.
shortWarn: I2C address 0x69 (tie BMI160 SAO→GND if using both).
howToConnect: Connect VCC (pin 1), SDA (pin 2), SCL (pin 3) and GND (pin 5) to any K-Comp I²C header (H1–H3), and tie SEL (pin 4) to GND as well. If SEL is left open, the sensor starts in UART mode and stays invisible on the I²C bus.
summary: The SPS-30 is a scientific-grade optical particle counter. It acts as an air quality monitor, pulling in environmental air to measure the microscopic specks of dust, smoke, and pollen floating around.
ideas:
  - Classroom air-quality traffic light
  - 3D-printer / soldering fume detector
  - Portable dust logger
flowDir: in
flow:
  - Air
  - Internal Fan
  - Laser Beam
  - Photodiode
  - I2C Data
  - MCU
flowNote: Laser light scattering counts and sizes airborne particles at ~1 Hz over I2C.
hardwarePitfalls:
  - critical: Pin 4 (SEL) on the SPS30 connector MUST be tied to GND for I2C mode; leaving it floating selects UART mode.
  - warning: Requires a stable 5V supply (~60 mA continuous, ~80 mA fan startup peak); 3.3V is insufficient.
  - tip: In 16-bit integer mode, extreme particle density (e.g. candle smoke) saturates readings at 65535.
---

A fan inside the sensor pulls air through a chamber. As the air passes, a **laser beam** illuminates the particles.

- **Laser Scattering:** When a particle passes through the laser a photodiode catches this light. By measuring the flash, the sensor knows how big the particle was!
- **Categorization:** It sorts these particles based on their size: `PM1.0` (tiny smoke), `PM2.5` (fine dust/exhaust), `PM4.0`, and `PM10.0` (large pollen/heavy dust).
