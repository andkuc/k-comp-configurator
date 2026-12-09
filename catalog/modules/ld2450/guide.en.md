---
docQuality: reviewed
friendlyName: Multi-Target Motion Radar
subtitle: 24GHz Multi-Target XY Tracking Radar
maxReason: Uses SoftwareSerial UART (one SoftwareSerial listener on ATmega328P).
shortWarn: Lower radar baud to ≤19200 for AVR SoftwareSerial.
howToConnect: Connect 5V→5V, GND→GND, and cross TX → K-Comp RX and RX → K-Comp TX on the 4-pin PCB header.
summary: Tracks the live X/Y position and speed of up to 3 moving people at once using 24 GHz radar — you can draw live radar dots on the OLED!
ideas:
  - Live sci-fi radar screen on OLED
  - Zone-based room alarm
  - Automatic servo spotlight that follows you
flowDir: in
flow:
  - Up to 3 Targets
  - 24 GHz Multi-Antenna
  - X/Y Radar DSP
  - UART (Crossed)
  - K-Comp V2
flowNote: "UART serial: cross TX ↔ RX; lower baud rate to ≤19200 for reliable reception on the ATmega328P."
hardwarePitfalls:
  - warning: Outputs 256000 baud by default; reduce baud rate before connecting to AVR SoftwareSerial.
  - warning: Like the LD2410C, lower its baud rate to ≤19200 for AVR SoftwareSerial.
  - tip: Best at tracking moving people within a 6-meter cone.
  - tip: Mount the radar upright facing the room with no metal plates directly in front of the golden patch antennas.
---

The HLK-LD2450 is a 24 GHz multi-target millimeter-wave radar with multiple receiving antenna elements. By comparing both echo flight time (distance) and tiny phase differences between its antennas (angle of arrival), its onboard radar processor tracks the live 2D X/Y coordinates and speed of up to three moving people simultaneously within a 6-meter fan. It packages these live target coordinates into binary frames transmitted continuously over serial UART.
