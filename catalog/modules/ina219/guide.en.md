---
docQuality: reviewed
friendlyName: Current & Voltage Sensor
subtitle: DC Current, Bus Voltage & Power Sensor
maxReason: Default I²C address 0x40.
howToConnect: Connect VCC, GND, SCL, and SDA to any I²C header (H1–H3). Wire the device you want to measure IN SERIES through the green VIN+ / VIN− screw terminals.
summary: The INA219 acts like a digital multimeter built directly into your circuit. It measures voltage, current, and energy consumption (power) at the same time over the I²C bus.
ideas:
  - Solar panel power meter
  - USB / battery capacity tester
  - Motor load & stall monitor
flowDir: in
flow:
  - Power Supply
  - 0.1 Ω Shunt
  - INA219
  - I2C Data
  - MCU
flowNote: High-side 0.1 Ω shunt drop and VIN- bus voltage are digitized with 128x hardware averaging.
hardwarePitfalls:
  - critical: Always wire the INA219 on the High-Side ([Supply +] -> [VIN+ | INA219 | VIN-] -> [Load] -> [GND]); Low-Side wiring reads 0.00 V bus and 0.0 mW power.
  - critical: The monitored load power supply must share a common GND with the MCU and INA219.
---

A microcontroller can only measure voltage, not current. The INA219 solves this problem with two main parts:

- **Shunt resistor:** A `0.1 Ω` resistor (labeled `R100`) sits between the `VIN+` and `VIN-` terminals. All electricity traveling to your component must flow through this resistor.
- **The Voltmeter Chip (INA219):** The chip measures the voltage before and after the resistor to see how much electrical pressure drops across it.

**How it measures voltage, current, and power:**

- **Bus Voltage (V):** The sensor measures the supply voltage between `VIN-` and `GND` to check how many Volts reach your consumer.
- **Current (mA):** When electricity flows through the `0.1 Ω` resistor, it loses a tiny amount of voltage called the shunt voltage. Since the resistance is fixed at `0.1 Ω`, the chip uses Ohm's Law to calculate the current: `Current = Shunt Voltage / 0.1 Ω`.
