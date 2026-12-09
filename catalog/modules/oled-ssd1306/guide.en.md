---
docQuality: reviewed
friendlyName: OLED Display (SSD1306)
subtitle: 128×64 Monochrome I2C Display
maxReason: Two SSD1306 displays can share one I2C bus using addresses 0x3C and 0x3D.
howToConnect: Connect GND, VCC (3.3V or 5V), SCL, and SDA to the I2C bus.
summary: Crisp self-lit 128×64 pixel monochrome OLED display controlled over the 2-wire I2C bus.
ideas:
  - Sensor dashboard
  - Live bar graph
  - Menu UI
flowDir: out
flow:
  - MCU Framebuffer
  - I²C (SDA/SCL)
  - SSD1306 Driver
  - 128×64 OLED Pixels
flowNote: "I²C bus (default 0x3C, optional 0x3D): works at 3.3 V or 5 V and shares SDA/SCL with other I²C modules."
hardwarePitfalls:
  - warning: A full 128×64 monochrome framebuffer uses 1024 B of SRAM (fine on ESP32-S3; watch SRAM budget on ATmega328P).
  - warning: Verify the printed GND/VCC pin order (GND-VCC-SCL-SDA vs. VCC-GND-SCL-SDA) before powering up — two common pinouts exist.
---

An OLED panel consists of 128×64 microscopic organic light-emitting diodes driven by the SSD1306 controller IC. Because each lit pixel emits its own light without a backlight, contrast is razor-sharp and power draw scales directly with the number of white pixels. The MCU prepares an in-RAM pixel buffer (1024 bytes) and transfers it over the 2-wire I²C bus.
