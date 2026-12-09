---
docQuality: reviewed
friendlyName: Light Sensor (Lux)
subtitle: Ambient Light Intensity (Lux)
maxReason: Hardware supports up to 2 modules via I²C addresses 0x23 (ADDR=GND) and 0x5C (ADDR=VCC).
howToConnect: Connect VCC, GND, SCL, and SDA to any K-Comp I²C header (H1–H3). Leave ADDR unconnected.
summary: The GY-302 (featuring the BH1750 chip) is a digital ambient light sensor that measures light intensity in Lux. It features resolution switching, allowing you to choose between standard reading, high-precision scanning for dark environments, or fast/low-resolution readings.
ideas:
  - Automatic night light
  - Screen auto-brightness demo
  - Laser tripwire alarm
flowDir: in
flow:
  - Ambient Light
  - BH1750 Sensor
  - I2C Data
  - MCU
flowNote: An integrated photodiode and 16-bit ADC convert ambient light directly into Lux.
hardwarePitfalls:
  - warning: Default I2C address is 0x23 (ADDR LOW/unconnected); pulling ADDR HIGH changes it to 0x5C.
  - tip: GY302_MODE_HIGH improves resolution to 0.5 lx for dim environments but halves the maximum measurable Lux (~27,306 lx).
---

Think of the GY-302 like a microscopic solar panel combined with a bucket and a stopwatch.

- **The Photodiode (Catching Light):** Inside the chip is a semiconductor called a photodiode. When photons hit this diode, it converts that light energy into a tiny electrical current. The brighter the room, the stronger the current.
- **The ADC (Counting the Light):** The sensor uses an internal Analog-to-Digital Converter (ADC) to collect this current for a specific amount of time. It then turns that measurement into a 16-bit raw digital number.
- **The Math (Lux Conversion):** To translate this raw machine number into a true Lux value, the standard conversion factor requires us to divide the raw number by `1.2` (and by `2` in `GY302_MODE_HIGH`).
