---
docQuality: reviewed
sourceHash: 400807b3
friendlyName: Anwesenheits-Radar
subtitle: 24-GHz mmWave Personenerkennung
maxReason: Nutzt SoftwareSerial (UART — ein aktiver SoftwareSerial-Empfänger am ATmega328P).
shortWarn: Radar-Baudrate für AVR-SoftwareSerial auf ≤19200 reduzieren.
howToConnect: VCC→5V, GND→GND verbinden und TX → K-Comp RX sowie RX → K-Comp TX kreuzen.
summary: Der LD2410C ist ein „mmWave-Radar“-Sensor. Anders als einfache Bewegungsmelder (PIR), die nur Bewegung sehen, sendet dieses Radar hochfrequente Funkwellen aus, um Anwesenheit zu erkennen. Es enthält einen 24-GHz-Funksender und -empfänger. Es erkennt sogar ruhende Personen anhand der winzigen Atembewegungen.
ideas:
  - Schreibtischlampe, die beim stillen Sitzen an bleibt
  - Raumbelegungs-Zähler
  - Berührungsloses Display-Aufwecken
flowDir: in
flow:
  - Radarwellen
  - Reflexion
  - LD2410C-Chip
  - UART-Seriell
  - MCU
flowNote: 24-GHz-FMCW-Reflexionen werden direkt am Modul ausgewertet und laufend als binäre UART-Frames gesendet.
hardwarePitfalls:
  - critical: Werkseinstellung ist 256000 Baud (zu schnell für AVR SoftwareSerial); für AVR auf 9600 Baud umstellen bzw. für die Bluetooth-App zurück auf 256000 Baud.
  - warning: 24-GHz-Radar durchdringt Kunststoff und dünnes Holz, wird aber von Metall blockiert; stabile 5V-Versorgung (~80 mA) bereitstellen.
---

- **Technologie:** Es nutzt „FMCW“-Radartechnik (Frequency Modulated Continuous Wave), ähnlich wie in modernen Autos.
- **Erfassungswinkel:** Es sieht einen Kegel von etwa `60°`. Durch Metall kann es nicht blicken, aber es **sieht durch Kunststoff und dünnes Holz** (du kannst es also unsichtbar in einem 3D-gedruckten Gehäuse verstecken!).
- **Stromversorgung:** Es benötigt `5V` und verbraucht etwa `80 mA`.
