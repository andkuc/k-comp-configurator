---
docQuality: reviewed
friendlyName: USB Keyboard & Mouse Adapter
subtitle: UART-to-USB Keyboard & Mouse Emulator
maxReason: Uses SoftwareSerial UART and acts as one USB HID device; multiple instances cause serial & USB conflicts.
howToConnect: "Connect 5V→5V, GND→GND, and CROSS data pins: Module TX → K-Comp RX, Module RX → K-Comp TX. Plug the USB end into a PC."
summary: The CH9329 Module is a serial-to-HID (Human Interface Device) converter. When you plug it into a computer via USB, the computer believes you have plugged in a standard mouse and keyboard.
ideas:
  - Tilt-controlled PC game controller (with GY-BMI160)
  - Custom macro keypad for shortcuts
  - Joystick mouse for accessibility
flowDir: out
flow:
  - MCU
  - Serial Data (UART)
  - CH9329 Chip
  - USB Cable
  - Target Computer
flowNote: UART frames from the MCU are translated by the CH9329 into standard USB HID mouse and keyboard reports.
hardwarePitfalls:
  - warning: The CH9329 must be in Mode 0 (Mouse & Keyboard, no jumpers on the MODE/CFG pins) at 9600 baud; if altered to 115200 baud or another mode, it will ignore commands.
  - warning: Cross UART lines between the MCU and the module (MCU RX to CH9329 TX, MCU TX to CH9329 RX) with common 5V/GND.
---

- **Simulation:** The module does not have physical keys or a laser sensor. Instead, it listens for serial commands from the **MCU** and translates them into standard USB HID packets.
- **The "Unbrick" Mode:** The CH9329 chip has several modes. It must be in **Mode 0** (Standard Mouse & Keyboard) to work with this library.
- **Baud-Rate:** The CH9329 must be configured to `9600` baud. If your module was altered to `115200` baud it will not understand the commands sent by this library.
