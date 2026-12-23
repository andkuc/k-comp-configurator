---
docQuality: reviewed
friendlyName: Round Color Display (in progress)
subtitle: 1.28" 240×240 RGB IPS Display, not usable yet
maxReason: "In progress: one round display per design."
shortWarn: "In progress, do not wire it yet: the real board uses SPI, so the I²C wiring shown here does not work."
howToConnect: Do not wire this module yet. The real GC9A01 board uses SPI with 7 pins (VCC, GND, SCL = clock, SDA = data, DC, CS, RST), and the configurator does not support this bus yet.
summary: A crisp circular 240×240 full-color IPS screen — ideal for smartwatch faces, speedometers, gauges, and animated robot eyes!
ideas:
  - Smartwatch / analog clock dial
  - Car speedometer or tilt gauge
  - Expressive animated robot eye
flowDir: out
flow:
  - MCU
  - SPI Commands (in progress)
  - TFT Controller + VRAM
  - 240×240 RGB Matrix
  - Round Color Screen
flowNote: The display is driven over SPI (clock, data, DC, CS, RST). Support for this bus is in progress.
hardwarePitfalls:
  - critical: "In progress: the real board does not answer on I²C. SCL and SDA on its header are the clock and data lines of SPI."
  - warning: The GC9A01 chip uses 3.3V logic; a 5V board such as K-Comp V2 needs level shifting on the signal lines.
  - tip: A full 240×240 image takes 115 KB, so a board with 2 KB SRAM can only draw it in small parts.
---

This 1.28-inch circular color display packs a 240×240 pixel TFT-LCD glass matrix, a white LED backlight and a display driver (GC9A01) with its own image memory. The MCU sends drawing commands and pixel data over the fast SPI bus; the driver stores them and refreshes every RGB subpixel on its own. I²C would be far too slow for this amount of data.
