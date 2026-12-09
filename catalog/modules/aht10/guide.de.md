---
docQuality: reviewed
sourceHash: ae9c5f58
friendlyName: Feuchte- & Temperatursensor
subtitle: Temperatur & relative Luftfeuchtigkeit
maxReason: Feste I²C-Adresse 0x38 — standardmäßig nur einmal pro I²C-Bus.
howToConnect: Verbinde VIN, GND, SCL und SDA mit einem freien I²C-Header (H1–H3) am K-Comp.
summary: "Der AHT10 ist ein hochpräziser digitaler Sensor, der zwei Umgebungsgrößen misst: Umgebungstemperatur (Wärme) und Relative Luftfeuchtigkeit (Feuchtigkeit in der Luft). Er ist genauer und zuverlässiger als ältere analoge Sensoren, weil er die Messwerte bereits intern verarbeitet, bevor er sie an den Mikrocontroller sendet."
ideas:
  - Smarter Raumklima-Monitor
  - Gewächshaus-Feuchtigkeitsregler
  - Atemfeuchte-Tester
flowDir: in
flow:
  - Umgebungsluft
  - AHT10-Sensor
  - ADC
  - I2C-Daten
  - MCU
flowNote: Interne 20-Bit-Wandlung liefert kalibrierte digitale Messwerte über I2C.
hardwarePitfalls:
  - warning: Der AHT10 benötigt mindestens 75 ms pro interner Messung (der Treiber wartet 80 ms pro Abruf).
  - warning: Dauerhaftes Abfragen ohne Pause erwärmt den Chip; nur alle 2 bis 5 Sekunden messen.
  - tip: Standard-I2C-Adresse ist 0x38 (AHT10_ADDR_DEFAULT); Alternativadresse 0x39 über AHT10_ADDR_ALT.
---

Der Sensor nutzt ein spezielles kapazitives Messelement für Feuchtigkeit und einen Halbleiter zur Temperaturmessung.

- **Relative Luftfeuchtigkeit (RH):** Misst, wie viel Wasserdampf in der Luft enthalten ist im Vergleich zur maximal möglichen Menge bei der aktuellen Temperatur (`0%` bis `100%`).
- **Digitale Präzision:** Der *AHT10* wandelt Messwerte intern in digitale 20-Bit-Werte um und verpackt sie in einen 6-Byte-I²C-Frame. Dadurch bleiben die Messungen auch bei längeren Leitungen oder in der Nähe anderer Elektronik genau.
