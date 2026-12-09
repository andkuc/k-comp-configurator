---
docQuality: reviewed
sourceHash: faeafe73
friendlyName: Bodenfeuchtesensor
subtitle: Korrosionsfreie kapazitive Sonde
maxReason: Am K-Comp gibt es maximal 2 externe Analog-Pins (A3 sowie A0 bei S1-3 AUS).
howToConnect: VCC→5V, GND→GND und AOUT → A3 (oder A0 bei S1-3 AUS).
summary: Dieser kapazitive Bodenfeuchtesensor ist ein robuster, korrosionsbeständiger Sensor zur Messung des Wassergehalts in Erde oder Substrat. Anders als ältere, billigere Sensoren, die Strom direkt durch den Boden leiten (wodurch sie in wenigen Tagen rosten und sich auflösen), arbeitet dieser Sensor wie ein großer Kondensator und ist im normalen Einsatz praktisch unverwüstlich.
ideas:
  - „Gieß mich!“-Pflanzenwächter
  - Zwei-Pflanzen-Feuchtevergleich (bis zu 2 Sonden)
  - Automatische Servo-Bewässerung
flowDir: in
flow:
  - Bodenfeuchte
  - Leiterbahnen (Kondensator)
  - 555-Timer-IC
  - Analogspannung
  - ADC
  - MCU
flowNote: Mehr Wasser im Boden erhöht die Kapazität und senkt die analoge Ausgangsspannung.
hardwarePitfalls:
  - warning: Trockene Luft liefert eine HOHE Spannung, Wasser eine NIEDRIGE Spannung (invertierte Kennlinie).
  - warning: Günstige v1.2-Module streuen stark; eigenen Sensor trocken und im Wasser vermessen und kalibrieren.
  - critical: Nur die untere beschichtete Messfläche bis zur weißen Linie einstecken — obere Elektronik trocken halten.
---

Der Sensor nutzt eine hochfrequente Messschaltung, um Feuchtigkeit zu erfassen, ohne dass Metallteile direkt mit Wasser in Berührung kommen.

- **Kapazität:** Die beiden schwarzen Messflächen in der Erde erzeugen ein unsichtbares elektromagnetisches Feld. Wasser besitzt eine sehr hohe Dielektrizitätszahl und beeinflusst dieses Feld stark.
- **Analogwandlung:** Ein Mikrochip auf der Platine (ein `555`-Timer) misst diese Veränderung und wandelt sie in eine analoge Spannung um. Je mehr Wasser vorhanden ist, desto niedriger ist die Ausgangsspannung!
