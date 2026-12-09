---
docQuality: reviewed
sourceHash: 7aca8873
friendlyName: Gestensensor
subtitle: Berührungslose 9-Wege-Gestenerkennung
maxReason: Feste I²C-Adresse 0x73.
howToConnect: Verbinde VCC, GND, SCL und SDA mit einem K-Comp I²C-Header (H1–H3). INT bleibt frei.
summary: Der PAJ7620U2 ist ein optischer Sensor, der neun 3D-Handgesten über den K-Comp-I²C-Bus erkennt. Er erfasst Hoch, Runter, Links, Rechts, Vorwärts, Rückwärts, Im Uhrzeigersinn, Gegen den Uhrzeigersinn und Winken völlig berührungslos.
ideas:
  - Berührungslose Snake- oder Pong-Steuerung
  - Wisch-Steuerung für Musik / Präsentationen
  - Magisches Wink-Türschloss
flowDir: in
flow:
  - Handbewegung
  - IR-LED & Optik-Array
  - Gesten-DSP
  - I2C-Bus
  - MCU
flowNote: Eine integrierte IR-LED und ein CMOS-Optik-Array erkennen 9 Handgesten mit bis zu 240 fps.
hardwarePitfalls:
  - tip: Führe Handgesten 5 bis 15 cm über der Linse im 60°-Sichtfeld aus, um sie zuverlässig zu erkennen.
  - warning: Starkes direktes Sonnenlicht oder externe IR-Lampen können das CMOS-Array übersteuern und Gesten verschlucken.
---

Das Modul kombiniert eine integrierte **Infrarot-LED** mit einem **optischen CMOS-Array**, um Handbewegungen zu verfolgen. Ein interner **Digitaler Signalprozessor (DSP)** wertet das reflektierte Infrarotlicht mit bis zu `240 fps` aus.
