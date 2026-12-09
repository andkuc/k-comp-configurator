---
docQuality: reviewed
sourceHash: a83ccc14
friendlyName: Bluetooth-Modul
subtitle: Onboard-Slot Bluetooth 2.0 Seriell
maxReason: Steckt direkt im einzelnen Onboard-Funk-Slot (nicht gleichzeitig mit ESP-8266 möglich).
shortWarn: Nutzt Onboard-Funk-Slot (S1-7 & S1-8 EIN → reserviert D6/D7).
howToConnect: Direkt in die beschriftete HC-05-Buchse auf der K-Comp-Platine stecken — keine Jumper-Kabel nötig! DIP-Schalter S1-7 und S1-8 auf EIN stellen.
summary: Fügt klassisches Bluetooth (Seriell) hinzu, um Befehle von einer Android-App an den K-Comp zu senden oder Sensordaten ans Smartphone zu streamen.
ideas:
  - Smartphone-gesteuertes Roboterauto
  - Drahtloses Sensor-Dashboard am Handy
  - Bluetooth-LED- / Summer-Steuerung
flowDir: bi
flow:
  - K-Comp V2
  - Slot D6/D7 (S1-7,8)
  - HC-05 Bluetooth-Chip
  - 2,4-GHz-Funk
  - Smartphone / PC
flowNote: "Onboard-Wireless-Slot (bidirektional): keine Jumper-Kabel nötig — einfach DIP S1-7 und S1-8 auf ON stellen."
hardwarePitfalls:
  - warning: Nutzt D6 und D7 intern über S1-7 & S1-8.
  - tip: Kann nicht gleichzeitig mit dem ESP-8266 WLAN-Modul eingesteckt werden.
  - tip: Standard-Bluetooth-PIN ist meist 1234 oder 0000.
  - tip: Werden gesendete Texte aus der Smartphone-App ignoriert, in den App-Einstellungen Zeilenende „CR+LF“ aktivieren.
---

Das HC-05-Modul ist eine klassische 2,4-GHz-Bluetooth-Seriellbrücke (SPP). Sein Funkchip wandelt normale 9600-Baud-UART-Zeichen vom K-Comp in verschlüsselte Bluetooth-Funkpakete für Smartphone oder PC um — und umgekehrt für empfangene Befehle. Durch direktes Einstecken in den K-Comp-Onboard-Steckplatz werden Stromversorgung sowie die gekreuzten TX/RX-Leitungen über die DIP-Schalter S1-7 und S1-8 sauber auf D6 und D7 geschaltet.
