---
docQuality: reviewed
friendlyName: Motion & Tilt Sensor (IMU)
subtitle: 6-Axis Gyroscope & Accelerometer
maxReason: Hardware supports up to 2 modules via I²C addresses 0x69 (default) and 0x68 (SAO=GND).
shortWarn: Skip 3V3 pin between VIN & GND! Connect 5V to VIN.
protoNote: Seats directly in the red Prototyping Area for stable motion sensing (skip the 3V3 pin!).
howToConnect: "Seats nicely on the red Prototyping Area! Connect VIN→5V, GND→GND, SCL→SCL, SDA→SDA on H1–H3. IMPORTANT: skip the 3V3 pin right next to VIN!"
summary: "The BMI160 is a \"6-axis\" Inertial Measurement Unit (IMU). It contains two sensors in one tiny package: a 3-axis Accelerometer (gravity and tilt) and a 3-axis Gyroscope (rotation speed). It allows you to detect if the device is being tilted, shaken, or spun and to get X, Y and Z angle."
ideas:
  - Tilt-controlled marble maze on OLED
  - Digital spirit level
  - Step counter / shake-to-roll dice
flowDir: in
flow:
  - Motion
  - BMI160 Chip
  - Analog Voltage / ADC
  - I2C Data
  - MCU
flowNote: Gravity anchors Pitch & Roll digitally; Yaw is numerically integrated from gyroZ.
hardwarePitfalls:
  - warning: Default I2C address is 0x69 (SDO floating/HIGH); breakouts with SDO pulled LOW use 0x68.
  - warning: Gravity cannot measure flat rotation, so Yaw (angleZ) drifts over time and requires fast sampling (<= 50 ms).
---

- **Accelerometer:** Measures the force of gravity (`9.81 m/s²`). By seeing which direction gravity is pulling, the chip calculates **Pitch** and **Roll**.
- **Gyroscope:** Measures how fast the device is spinning in degrees per second. Unlike the accelerometer, it doesn't care about gravity; it only feels movement.
- **Communication:** It uses the **I²C protocol** and shares `SDA` and `SCL` wires with the display.
