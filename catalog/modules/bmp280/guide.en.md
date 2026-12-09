---
docQuality: reviewed
friendlyName: Pressure & Temp Sensor
subtitle: Temperature & Barometric Pressure
maxReason: Hardware supports up to 2 modules via I²C addresses 0x76 (SDO=GND) and 0x77 (SDO=VCC).
howToConnect: Plug its 4 active pins (VCC, GND, SCL, SDA) into any K-Comp I²C header (H1, H2, or H3). Leave the grayed-out CSB and SDO pins unconnected.
summary: The BMP280 is a high-precision digital sensor designed to measure Barometric Pressure and Temperature. Because air pressure changes predictably with elevation, this sensor is famously used to calculate Altitude (height above sea level).
ideas:
  - Classroom weather station
  - Elevator floor / altitude tracker
  - Storm pressure-drop alarm
flowDir: in
flow:
  - Environmental Air
  - BMP280 Diaphragm
  - ADC
  - I2C Data
  - MCU
flowNote: Factory calibration values compensate temperature and pressure digitally.
hardwarePitfalls:
  - warning: Default I2C address is 0x76 (SDO LOW); modules with SDO HIGH use 0x77.
  - tip: If air pressure changes by 1 hPa due to weather, calculated altitude shifts by ~8.5 m.
  - critical: BMP280 reports chip ID 0x58, whereas the visually similar BME280 reports 0x60.
---

Inside the chip is a tiny "piezoresistive" diaphragm that bends slightly under the weight of the atmosphere.

- **Pressure:** It measures the **Absolute Pressure** of the air around it in Pascals (`Pa`).
- **Temperature:** It includes a temperature sensor needed to compensate for the pressure readings (cold air is denser than hot air).
- **Digital Precision:** Like the **AHT10**, it processes data internally and sends a digital signal, making it immune to electrical noise.
