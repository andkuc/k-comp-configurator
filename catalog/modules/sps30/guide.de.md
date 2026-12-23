---
docQuality: reviewed
sourceHash: 4be20604
friendlyName: Feinstaubsensor (PM)
subtitle: Laser-Feinstaubsensor (PM1.0 / PM2.5 / PM4 / PM10)
maxReason: Feste I²C-Adresse 0x69 und zieht ca. 60 mA für den internen Laser-Lüfter.
shortWarn: "I²C-Adresse 0x69 (bei Kombination mit BMI160: dort SAO→GND)."
howToConnect: VCC (Pin 1), SDA (Pin 2), SCL (Pin 3) und GND (Pin 5) mit einem K-Comp I²C-Header (H1–H3) verbinden und SEL (Pin 4) ebenfalls auf GND legen. Bleibt SEL offen, startet der Sensor im UART-Modus und ist am I²C-Bus nicht sichtbar.
summary: Der SPS-30 ist ein optischer Partikelzähler auf Laborniveau. Er arbeitet als Luftqualitätsmonitor, saugt Umgebungsluft an und misst mikroskopisch kleine Staubpartikel, Rauch und Pollen in der Luft.
ideas:
  - Klassenraum-Luftgüte-Ampel
  - 3D-Drucker- & Lötrauch-Detektor
  - Mobiler Feinstaub-Logger
flowDir: in
flow:
  - Luft
  - Interner Lüfter
  - Laserstrahl
  - Fotodiode
  - I2C-Daten
  - MCU
flowNote: Laser-Streulicht zählt und klassifiziert luftgetragene Partikel mit ~1 Hz über I2C.
hardwarePitfalls:
  - critical: Pin 4 (SEL) am SPS30-Stecker MUSS für den I2C-Modus auf GND liegen; offen wählt der Sensor UART.
  - warning: Benötigt stabile 5V (~60 mA dauerhaft, ~80 mA Anlaufspitze für den Lüfter); 3,3V reichen nicht aus.
  - tip: Im 16-Bit-Integer-Modus sättigen extrem hohe Partikeldichten (z. B. Kerzenrauch) bei 65535.
---

Ein Lüfter im Inneren des Sensors saugt Luft durch eine Messkammer. Während die Luft vorbeiströmt, beleuchtet ein **Laserstrahl** die Partikel.

- **Laser-Streuung:** Wenn ein Partikel durch den Laser fliegt, fängt eine Fotodiode das Streulicht auf. Anhand dieses Lichtblitzes erkennt der Sensor, wie groß das Partikel war!
- **Kategorisierung:** Er sortiert die Partikel nach ihrer Größe: `PM1.0` (feinster Rauch), `PM2.5` (Feinstaub/Abgase), `PM4.0` und `PM10.0` (Pollen/Grobstaub).
