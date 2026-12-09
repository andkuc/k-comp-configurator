---
docQuality: reviewed
friendlyName: Soil Moisture Sensor
subtitle: Corrosion-Free Capacitive Probe
maxReason: K-Comp has at most 2 external analog pins (A3 and A0 with S1-3 OFF).
howToConnect: Connect VCC→5V, GND→GND, and AOUT → A3 (or A0 with S1-3 OFF).
summary: This Capacitive Soil Moisture Sensor is a robust, corrosion-resistant sensor used to measure how much water is in soil or dirt. Unlike older, cheaper sensors that pass electricity directly through the soil (which causes them to rust and dissolve in days), this sensor acts like a giant capacitor, making it practically indestructible in normal use.
ideas:
  - "\"Water me!\" smart plant monitor"
  - Two-plant moisture comparison (up to 2 probes)
  - Automatic servo watering system
flowDir: in
flow:
  - Ambient Moisture
  - PCB Traces (Capacitor)
  - 555 Timer IC
  - Analog Voltage
  - ADC
  - MCU
flowNote: Higher soil water content raises capacitance and lowers the analog output voltage.
hardwarePitfalls:
  - warning: Dry air yields a HIGH analog voltage while water yields a LOW voltage (inverted curve).
  - warning: Budget v1.2 sensors vary widely between units; measure your specific probe dry and submerged before calibrating.
  - critical: Only insert the lower coated prongs up to the white line — never submerge the upper electronics or connector.
---

The sensor uses a specialized high-frequency circuit to detect moisture without ever exposing its metal parts to the water.

- **Capacitance:** The two black prongs pushed into the dirt create an invisible electromagnetic field. Water has a very high dielectric constant, meaning it heavily disrupts this field.
- **Analog conversion:** A microchip on the board (a `555` timer) measures that disruption and turns it into a raw analog voltage. The more water there is, the lower the voltage output!
