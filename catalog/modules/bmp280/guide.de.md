---
docQuality: reviewed
sourceHash: 9de895c4
friendlyName: Luftdruck- & Temperatursensor
subtitle: Temperatur & barometrischer Luftdruck
maxReason: Hardware unterstützt bis zu 2 Module über die I²C-Adressen 0x76 (SDO=GND) und 0x77 (SDO=VCC).
howToConnect: Verbinde die 4 aktiven Pins (VCC, GND, SCL, SDA) mit einem beliebigen K-Comp I²C-Header (H1, H2 oder H3). Die ausgegrauten Pins CSB und SDO bleiben frei.
summary: Der BMP280 ist ein hochpräziser digitaler Sensor zur Messung von Luftdruck und Temperatur. Da sich der Luftdruck mit der Höhe vorhersagbar ändert, wird dieser Sensor häufig genutzt, um die Höhe (über dem Meeresspiegel) zu berechnen.
ideas:
  - Klassenraum-Wetterstation
  - Aufzug-Stockwerk- & Höhenmesser
  - Sturm- & Luftdruckabfall-Alarm
flowDir: in
flow:
  - Umgebungsluft
  - BMP280-Membran
  - ADC
  - I2C-Daten
  - MCU
flowNote: Werkskalibrierdaten kompensieren Temperatur und Luftdruck direkt digital.
hardwarePitfalls:
  - warning: Standard-I2C-Adresse ist 0x76 (SDO LOW); Module mit SDO HIGH nutzen 0x77.
  - tip: Ändert das Wetter den Luftdruck um 1 hPa, verschiebt sich die berechnete Höhe um ~8,5 m.
  - critical: Der BMP280 meldet Chip-ID 0x58, während der optisch ähnliche BME280 die ID 0x60 liefert.
---

Im Inneren des Chips befindet sich eine winzige „piezoresistive“ Membran, die sich unter dem Gewicht der Atmosphäre leicht durchbiegt.

- **Luftdruck:** Er misst den **absoluten Luftdruck** der Umgebung in Pascal (`Pa`).
- **Temperatur:** Ein integrierter Temperatursensor kompensiert die Druckmessung (kalte Luft ist dichter als warme Luft).
- **Digitale Präzision:** Wie der **AHT10** verarbeitet er die Daten intern und sendet ein digitales Signal, das unempfindlich gegen elektrische Störungen ist.
