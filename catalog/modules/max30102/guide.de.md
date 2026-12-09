---
docQuality: reviewed
sourceHash: 2457543b
friendlyName: Puls- & Blutsauerstoffsensor
subtitle: Optischer Herzfrequenz- & SpO2-Sensor
maxReason: Feste I²C-Adresse 0x57 (nicht änderbar).
howToConnect: Verbinde VIN, GND, SCL und SDA mit einem K-Comp I²C-Header (H1–H3). INT bleibt unbeschaltet.
summary: Der MAX30102 ist ein hochempfindlicher optischer Sensor, der Herzfrequenz (BPM) und Blutsauerstoffsättigung (SpO2) misst. Er kommt in Smartwatches und medizinischen Pulsoximetern zum Einsatz.
ideas:
  - Fitness-Pulsmesser am OLED
  - Stress- & Reaktions-Pulsspiel
  - Lügendetektor-Demo
flowDir: in
flow:
  - Rot- & IR-LEDs
  - Fingergewebe
  - Fotodiode & ADC
  - I2C-FIFO
  - MCU
flowNote: 18-Bit-Rot- und IR-Messwerte fließen mit 100 Hz über den 32-Sample-Hardware-FIFO zur MCU.
hardwarePitfalls:
  - warning: Bewegung erzeugt optisches Rauschen, und zu starkes Drücken schnürt die Durchblutung ab und stoppt die Messung.
  - tip: Der MAX30102 hat die feste I2C-Adresse 0x57 (Part-ID 0x15); ohne Multiplexer passt nur ein Modul an den I2C-Bus.
---

Der Sensor nutzt zwei LEDs und einen empfindlichen Lichtdetektor (Fotodiode), um durch die Haut zu „blicken“:

- **Rote LED**: Dient vor allem zur Berechnung der **Sauerstoffsättigung**.
- **Infrarot-(IR)-LED**: Dient für die **Herzfrequenz** und zur Erkennung, ob ein Finger aufliegt.

#### 📉 Wie die Mathematik funktioniert

Die Bibliothek betreibt im Hintergrund eine „Math Engine“, um die Rohdaten auszuwerten.

- **Herzfrequenz**: Bei jedem Herzschlag strömt eine „Welle“ Blut in deinen Finger. Dieses Blut absorbiert mehr Infrarotlicht, wodurch das zurückgeworfene Licht kurz abfällt. Die Bibliothek misst die Zeit zwischen diesen Wellen (über den `100-Hz`-Abtasttakt des Sensors) und berechnet daraus die Schläge pro Minute.
- **Sauerstoffsättigung (SpO2)**: Hämoglobin absorbiert rotes und infrarotes Licht je nach Sauerstoffgehalt unterschiedlich stark. Die Bibliothek berechnet das Verhältnis beider Signale und ermittelt daraus einen Prozentwert – bei gesunden Personen typischerweise `95 % – 100 %`.
