---
docQuality: reviewed
sourceHash: 5b4de847
friendlyName: Finger-Pulssensor
subtitle: IR-Photoplethysmografie Finger-Puls
maxReason: Optischer Einzelnutzer-Pulssensor + einzelne Bibliotheksinstanz.
howToConnect: 5V→5V, GND→GND und SIG → A3 (oder A0 bei S1-3 AUS).
summary: "Der KY-039 ist ein sehr einfacher optischer Sensor zur Messung der Herzfrequenz. Er nutzt ein Verfahren namens Photoplethysmografie (PPG): Er leuchtet in deine Haut und misst, wie viel Licht zurückgeworfen wird oder hindurchgeht."
ideas:
  - Live-Pulskurve im Seriellen Plotter
  - Puls-Blinker mit roter LED
  - Atem-Biofeedback-Spiel
flowDir: in
flow:
  - IR-LED & Finger
  - Fototransistor
  - Analogspannung
  - ADC
  - MCU
flowNote: 20-ms-Blockmittelung (50-Hz-Entstörung) und 5-Fenster-Gleitmittel laufen per Software auf der MCU.
hardwarePitfalls:
  - warning: Zu starkes Drücken presst das Blut aus den Fingerkapillaren und lässt das Pulssignal verschwinden.
  - warning: Der offene Fototransistor nimmt Raumlicht und 50-Hz-Lampenflimmern auf; Sensor vor direktem Deckenlicht abschirmen.
---

Die Hardware besteht aus genau zwei Bauteilen:

- **Infrarot-LED**: Strahlt helles, unsichtbares Licht in deinen Finger.
- **Fototransistor**: Ein lichtempfindlicher Empfänger.

Bei jedem Herzschlag strömt Blut in die Kapillaren deiner Fingerspitze. Da Blut lichtundurchlässig ist, blockiert es kurzzeitig einen Teil des Infrarotlichts. Der Fototransistor erkennt diesen winzigen Lichteinbruch und verändert seine analoge Ausgangsspannung.
