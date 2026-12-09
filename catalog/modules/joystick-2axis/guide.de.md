---
docQuality: reviewed
sourceHash: c1bc3d4a
friendlyName: 2-Achsen-Joystick
subtitle: Doppel-Analogpotentiometer + Drucktaster
maxReason: Jeder Joystick belegt 2 analoge ADC-Kanäle (VRX + VRY) plus einen optionalen Taster-Pin.
howToConnect: Verbinde GND, VCC (Board-Logikspannung), VRX und VRY mit zwei ADC-Pins sowie optional SW mit einem Digital-Pin.
summary: Federzentrierter 2-Achsen-Analog-Joystick (zwei 10-kΩ-Potentiometer) mit optionalem Klick-Taster.
ideas:
  - Roboter-Fernsteuerung
  - Pan/Tilt-Servo-Steuerung
  - OLED-Menünavigation
flowDir: in
flow:
  - Auslenkung X/Y
  - 2× 10-kΩ-Poti
  - 2× Analog-ADC
  - MCU
flowNote: Belegt 2 ADC-Kanäle (VRX, VRY) + optionalen Digital-Pin SW; VCC an Board-Spannung anpassen.
hardwarePitfalls:
  - warning: VCC mit der Board-Logikspannung versorgen (3,3 V am ESP32-S3, 5 V am ATmega328P) und im Code eine kleine Totzone in der Mitte einbauen.
  - tip: Der Ruhewert in der Mitte schwankt leicht (~512 bei 10-Bit, ~2048 bei 12-Bit) — stets ±5 % Totzone vorsehen.
  - tip: Eine kleine Totzone (±5 %) um die Mittelstellung verhindert ungewolltes Driften.
---

Ein 2-Achsen-Joystick koppelt zwei rechtwinklig angeordnete 10-kΩ-Potentiometer (VRX und VRY) mit einer federzentrierten Mechanik sowie einem optionalen Drucktaster (SW). Auslenken verschiebt die Schleiferspannungen von VCC/2 weg.
