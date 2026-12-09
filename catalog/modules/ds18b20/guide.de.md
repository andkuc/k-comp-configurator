---
docQuality: reviewed
sourceHash: b3221378
friendlyName: Wasserdichter Temperaturfühler
subtitle: Wasserdichter 1-Wire-Temperatursensor
maxReason: Bis zu 2 Fühler ideal (z. B. Innen- vs. Außentemperatur oder Warm- vs. Kaltwasser).
shortWarn: Bereits mit 4,7-kΩ-Pull-up-Widerstand ausgestattet — direkt an 5V, GND & Digital-Pin.
howToConnect: Dein Labor-Fühler ist bereits fest mit dem 4,7-kΩ-Pull-up-Widerstand ausgestattet — kein zusätzlicher Breadboard-Widerstand nötig! Einfach Rot → 5V, Schwarz → GND und Gelb (DQ) → beliebiger freier Digital-Pin (z. B. D8).
summary: Der DS18B20 ist ein sehr genauer Temperatursensor in einer wasserdichten Sonde. Er eignet sich zum Messen der Temperatur von Flüssigkeiten, Erde oder rauen Umgebungen von -55°C bis +125°C.
ideas:
  - Smarter Tee- / Kakao-Temperaturalarm
  - Aquarium-Thermometer mit Warnung
  - Innen-/Außen-Dual-Temperaturlogger
flowDir: in
flow:
  - Umgebungswärme
  - Wasserdichte Hülse
  - Silizium-Temperatursensor
  - ADC & 1-Wire-Daten
  - MCU
flowNote: Der bidirektionale 1-Wire-Bus benötigt zwingend einen externen 4,7-kΩ-Pull-up zu 5 V.
hardwarePitfalls:
  - critical: Du MUSST einen 4,7-kΩ-Widerstand zwischen Datenleitung und 5V einbauen, sonst kommuniziert der Sensor nie.
  - warning: Nur die silberne Metallspitze ist wasserdicht; der schwarze Schrumpfschlauch schmilzt in kochendem Wasser und zerstört den Sensor.
---

Dieser Sensor verwendet das Kommunikationsprotokoll *1-Wire*. Anders als I²C (zwei Datenleitungen) erlaubt 1-Wire die Kommunikation über *einen einzigen digitalen Pin*.

- **Leitungen:** Der Sensor hat 3 Adern: **Schwarz (GND/0V)**, **Rot (Strom/5V)** und **Gelb (Datenleitung, z. B. D12)** + `4,7kΩ`-Widerstand zu `5V`.

⚠️ **Der Pull-up-Widerstand** Da die einzelne Datenleitung in beide Richtungen sendet, braucht sie „Hilfe“, um wieder auf „High“ zu kommen. **Du MUSST einen `4,7kΩ`-Widerstand zwischen Datenleitung und `5V` anschließen.** Vergisst du diesen Widerstand, kommuniziert der Sensor niemals!
