---
docQuality: reviewed
sourceHash: d1c8c94e
friendlyName: USB-Tastatur- & Maus-Adapter
subtitle: UART-zu-USB Tastatur- & Maus-Emulator
maxReason: Nutzt SoftwareSerial (UART) und agiert als einzelnes USB-HID-Gerät.
howToConnect: "5V→5V, GND→GND und Datenpins ÜBERKREUZEN: Modul TX → K-Comp RX, Modul RX → K-Comp TX. USB-Stecker in den PC stecken."
summary: Das CH9329-Modul ist ein Seriell-zu-HID-Wandler (Human Interface Device). Wenn du es per USB an einen Computer anschließt, glaubt der Computer, dass eine ganz normale Maus und Tastatur eingesteckt wurden.
ideas:
  - Kipp-gesteuerter PC-Gamecontroller (mit GY-BMI160)
  - Eigenes Makro-Keypad für Shortcuts
  - Joystick-Maus für Barrierefreiheit
flowDir: out
flow:
  - MCU
  - Serielle Daten (UART)
  - CH9329-Chip
  - USB-Kabel
  - Zielcomputer
flowNote: UART-Frames der MCU werden vom CH9329 in Standard-USB-HID-Maus- und Tastatur-Reports übersetzt.
hardwarePitfalls:
  - warning: Der CH9329 muss in Modus 0 (Maus & Tastatur, keine Jumper auf den MODE/CFG-Pins) bei 9600 Baud laufen; bei 115200 Baud oder anderem Modus ignoriert er Befehle.
  - warning: UART-Leitungen zwischen MCU und Modul über Kreuz verbinden (MCU RX an CH9329 TX, MCU TX an CH9329 RX) mit gemeinsamem 5V/GND.
---

- **Simulation:** Das Modul hat weder echte Tasten noch einen Lasersensor. Stattdessen lauscht es auf serielle Befehle der **MCU** und übersetzt diese in standardisierte USB-HID-Pakete.
- **Der „Unbrick“-Modus:** Der CH9329-Chip besitzt mehrere Betriebsmodi. Für diese Bibliothek muss er im **Modus 0** (Standard-Maus & Tastatur) laufen.
- **Baudrate:** Der CH9329 muss auf `9600` Baud eingestellt sein. Wurde dein Modul auf `115200` Baud umgestellt, versteht es die Befehle dieser Bibliothek nicht.
