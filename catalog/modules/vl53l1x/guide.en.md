---
docQuality: reviewed
friendlyName: Laser Distance Sensor
subtitle: Time-of-Flight Laser Distance (400 cm)
maxReason: Default I²C address 0x29 (conflicts with TCS34725 if combined).
howToConnect: Connect VIN, GND, SDA, and SCL to any K-Comp I²C header (H1–H3). Leave INT and SHUT unconnected.
summary: The TOF400C is a long-distance ranging module built around the VL53L1X chip. It acts as a LIDAR (Light Detection and Ranging) system, measuring distances up to 400 cm with mm resolution.
ideas:
  - Laser tape measure on OLED
  - People counter at a doorway
  - Robot obstacle avoidance
flowDir: in
flow:
  - Infrared Laser
  - Target Object
  - SPAD Receiver
  - I2C Data
  - MCU
flowNote: 940 nm Class 1 laser round-trip time (~10 ns at 1.5 m) is converted to mm via Dynamic SPAD Selection.
hardwarePitfalls:
  - critical: Remove any protective film or misaligned black cap over the optics; clipping the plastic causes optical crosstalk ('20 cm wall').
  - warning: Direct sunlight blinds the 940 nm SPAD receiver (use TOF400C_MODE_SHORT outdoors), and targets closer than 40 mm sit in the blindspot.
---

Unlike ultrasonic sensors (e.g. *HC-SR04*) that use sound, this is a *Time-of-Flight (ToF)* optical sensor.

- **The Laser:** It fires fast pulses of invisible, eye-safe `940 nm` infrared laser light (Class 1).
- **The Stopwatch:** It uses a highly sensitive *SPAD (Single Photon Avalanche Diode)* array to detect the light bouncing back off an object. By measuring the nanoseconds it took the light to return, it calculates the distance!
- **Example:** If you place your hand `1.5 m` away from the sensor, the laser pulse travels `3.0 m` total. The round-trip time is about `10 ns`.
