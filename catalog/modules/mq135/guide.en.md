---
docQuality: reviewed
friendlyName: Air Quality Gas Sensor
subtitle: NH3, NOx, CO2, Benzene & Smoke
maxReason: Internal heater draws ~150mA and K-Comp only has 2 freeable analog pins (A3, A0).
howToConnect: Connect VCC→5V, GND→GND, and AO (Analog Output) → A3 (or A0 if DIP S1-3 Potentiometer is OFF). Leave DO unconnected.
summary: "The MQ series are chemical sensors designed to detect specific types of gases and airborne pollution. They all share the same hardware design and are grouped together in one unified library (supporting up to 4 simultaneous sensors, including MQ-2, MQ-3, MQ-7, and MQ-135). MQ-2 (Smoke & Flammables): Detects smoke, butane, and propane. Build an alarm. MQ-3 (Alcohol Vapor): Detects ethanol and alcohol vapors. Build a \"breathalyzer\". MQ-135 (Air Quality): Detects general Volatile Organic Compounds (VOCs) and stale breath. It answers the simple question: \"Is the air fresh, or do we need to open a window?\""
ideas:
  - Classroom "open the window!" alert
  - Air-quality traffic light on OLED
  - Perfume / deodorant detector
flowDir: in
flow:
  - Polluted Air
  - Chemical Layer
  - Resistance Drop
  - ADC
  - MCU
flowNote: Heated tin-dioxide sensing layer lowers its resistance when target gases are present.
hardwarePitfalls:
  - critical: The internal 5V heater reaches up to 200 °C and needs at least 20 minutes to stabilize before trusting readings.
  - warning: Each MQ sensor draws ~800 mW (~160 mA at 5V) for heating; power multiple sensors from an adequate 5V rail.
  - warning: Calibrating in stale or smoky air sets 'bad air' as 0% — always calibrate in fresh outdoor air.
---

Inside the metal cap of an MQ sensor is a small heating element and a chemical coating. When target gases hit the hot coating, the electrical resistance of the sensor drops.

**These sensors must get HOT to work properly.** When you first plug them in, the readings will drift until the heater reaches operating temperature (up to `200°C`).
