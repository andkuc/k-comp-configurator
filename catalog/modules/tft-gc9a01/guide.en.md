---
docQuality: reviewed
friendlyName: Round Color Display (1.28")
subtitle: 240×240 RGB IPS Display (I2C)
maxReason: Single I²C display address (0x3D) and ~220 B SRAM overhead.
shortWarn: Connect via I2C (H1–H3). Use OLED Paged mode if combining displays.
howToConnect: Connect its 4 active I²C pins (VCC, GND, SCL, SDA) to any K-Comp I²C header (H1–H3). Leave the grayed-out DC, CS, and RST pins unconnected.
summary: A crisp circular 240×240 full-color IPS screen — ideal for smartwatch faces, speedometers, gauges, and animated robot eyes!
ideas:
  - Smartwatch / analog clock dial
  - Car speedometer or tilt gauge
  - Expressive animated robot eye
flowDir: out
flow:
  - K-Comp V2
  - I²C Commands (0x3D)
  - TFT Controller + VRAM
  - 240×240 RGB Matrix
  - Round Color Screen
flowNote: "I²C bus (0x3D): connect VCC, GND, SCL, and SDA to any I²C header (H1–H3); leave unused pins unconnected."
hardwarePitfalls:
  - tip: Connect to any I2C header (H1–H3). Switch onboard OLED to paged mode if using both displays.
  - tip: If using BOTH the onboard OLED and this Round TFT together, switch OLED to Paged mode to save 894 B of SRAM.
  - warning: I²C address is 0x3D (does not collide with onboard OLED at 0x3C).
  - tip: Only redraw areas that actually changed (instead of clearing the full screen every frame) for crisp, flicker-free animations over I²C.
---

This 1.28-inch circular color display packs a 240×240 pixel TFT-LCD glass matrix illuminated by a white LED backlight and controlled by an onboard display driver with its own video frame buffer. Instead of storing 115 KB of color pixels inside K-Comp’s 2 KB SRAM, K-Comp sends compact drawing commands (lines, shapes, text, gauges) over the two-wire I²C bus (SDA/SCL at address 0x3D). The display controller updates its internal pixel memory and drives every RGB subpixel continuously.
