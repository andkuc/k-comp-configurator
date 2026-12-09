---
docQuality: reviewed
friendlyName: Waterproof Temp Probe
subtitle: Waterproof 1-Wire Temperature Probe
maxReason: Up to 2 probes work great (e.g. indoor vs outdoor or hot vs cold water comparison).
shortWarn: Pre-equipped with pull-up resistor — wire directly to 5V, GND & Digital pin.
howToConnect: Your lab probe already comes pre-equipped with the 4.7 kΩ pull-up resistor built in — no extra breadboard resistor needed! Just connect Red → 5V, Black → GND, and Yellow (DQ) → any free digital pin (e.g. D8).
summary: The DS18B20 is a highly accurate temperature sensor sealed inside a waterproof probe. It is suitable for measuring the temperature of liquids, soil, or harsh environments from -55°C to +125°C.
ideas:
  - Smart tea / hot-chocolate temperature alert
  - Aquarium thermometer with alarm
  - Indoor vs. outdoor dual-probe logger
flowDir: in
flow:
  - Ambient Heat
  - Waterproof Casing
  - Silicon Temperature Sensor
  - ADC & 1-Wire Data
  - MCU
flowNote: Bidirectional 1-Wire bus requires an external 4.7 kΩ pull-up resistor to 5 V.
hardwarePitfalls:
  - critical: You MUST place a 4.7 kΩ resistor connecting the data wire and the 5V wire, otherwise the sensor will never communicate.
  - warning: Only the silver metal tip is waterproof; submerging the black heat-shrink in boiling water melts the adhesive and destroys the sensor.
---

This sensor uses a communication protocol called *1-Wire*. Unlike I²C (which requires two data lines) 1-Wire allows the controller to communicate with the sensor using only *a single digital pin*.

- **Wires:** The sensor has 3 pins: **Black (GND/0V)**, **Red (Power/5V)**, and **Yellow (data wire, e.g. D12)** + `4.7kΩ` resistor connected to `5V`.

⚠️ **The Pull-up Resistor** Because the single data wire must transmit data in both directions, it requires "help" to return to a "High" state. **You MUST place a `4.7kΩ` resistor connecting the data wire and the `5V` wire.** If you forget this resistor, the sensor will never communicate!
