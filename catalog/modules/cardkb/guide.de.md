---
docQuality: reviewed
sourceHash: f55bbd40
friendlyName: Mini-QWERTY-Tastatur
subtitle: M5Stack Mini-I²C-Tastatur
maxReason: Feste I²C-Adresse 0x5F.
howToConnect: "Die 4 Grove-Leitungen an einen beliebigen I²C-Header (H1–H3) anschließen: Rot=5V, Schwarz=GND, Gelb=SDA, Weiß=SCL."
summary: Eine daumengroße vollwertige QWERTY-Tastatur, die jeden Tastendruck per I²C an den K-Comp sendet — für Nachrichten, Passwörter oder Befehle direkt am Board!
ideas:
  - Mini-Funk-Chat (mit HC-12)
  - Passwort-Tresor oder Quizspiel
  - OLED-Texteditor / Taschenrechner
flowDir: in
flow:
  - Tastendruck
  - 50-Tasten-Matrix
  - Tastatur-MCU (ASCII)
  - I²C (SDA/SCL)
  - K-Comp V2
flowNote: "I²C-Bus: wird per 4-Pin-Grove-Kabel an H1–H3 gesteckt und liefert fertige ASCII-Zeichen (Adresse 0x5F)."
hardwarePitfalls:
  - tip: Unterstützt Shift- und Sym/Fn-Tasten für Zahlen und Sonderzeichen.
  - tip: Sehr leichtgewichtig im RAM (~60 B).
  - tip: Im Ruhezustand liefert das Keyboard den Wert 0 — in loop() daher nur Zeichen ungleich 0 verarbeiten.
---

50 einzelne Tasten direkt am Mikrocontroller würden Dutzende Pins verbrauchen. Das CardKB löst das mit einem eigenen Tastatur-Controller auf der Platine, der eine Zeilen-Spalten-Matrix abtastet. Bei jedem Tastendruck (inkl. Shift- und Sym/Fn-Kombinationen) entprellt der Chip den Kontakt, wandelt die Taste direkt in das passende ASCII-Zeichen um und hält dieses Byte bereit, bis das K-Comp es über den Zweidraht-I²C-Bus abholt.
