---
docQuality: reviewed
sourceHash: 9ffd7035
friendlyName: Digitale Waage / Wägezelle
subtitle: 24-Bit Wägezellen-ADC (+ 50-kg-Zellen)
maxReason: Nutzt 2 Digital-Pins und eine Kalibrierungs-Instanz in kcomp_hx711.h.
protoNote: Das rote Prototyping-Steckfeld nutzen, um die 4 Halbbrücken-Wägezellen sauber zur Wheatstone-Brücke zu verbinden.
howToConnect: VCC→5V, GND→GND, DT (Daten) → D2 und SCK (Takt) → D8 (oder zwei beliebige freie Digital-Pins). Wägezellen an E+/E−/A+/A− anschließen.
summary: Der Digitale Gewichtssensor kombiniert einen Aluminium-Wägezellenbalken mit dem HX711 24-Bit-Verstärkermodul. Er misst physikalische Kraft und wandelt sie in ein genaues Gewicht in Gramm (g) um.
ideas:
  - Digitale Grammwaage am OLED
  - Smarter Trinkflaschen-Füllstandstracker
  - Paket- & Schultaschen-Waage
flowDir: in
flow:
  - Objektgewicht
  - Alu-Biegebalken
  - Dehnungsmessstreifen
  - HX711 24-Bit-ADC
  - MCU
flowNote: Mikrovolt-Signale der Wheatstone-Brücke werden verstärkt (Gain 128) und als 24-Bit-Digitalwert ausgelesen.
hardwarePitfalls:
  - critical: Den Aluminium-Balken mit Distanzhülsen in Z-Form (Pfeil nach unten) montieren, damit die dünnen Stege frei biegen können.
  - warning: Eine 1-kg-Wägezelle biegt sich pro Gramm stärker als eine 5-kg-Zelle; Skalierungsfaktor immer anpassen oder mit Referenzgewicht kalibrieren.
---

Ein Mikrocontroller kann Gewicht nicht direkt messen. Deshalb wandelt der Sensor mechanische Durchbiegung in drei Schritten in ein elektrisches Signal um:

- **Der Biegebalken:** Der Aluminiumbalken hat in der Mitte eine Aussparung. Drückt ein Gewicht auf das freie Ende, biegen sich die dünnen Aluminiumstege mikroskopisch wie eine steife Feder.
- **Die Dehnungsmessstreifen:** Vier Messstreifen sind unter der weißen Schutzschicht auf die Stege geklebt. Sie bilden eine *Wheatstone-Brücke*, die bei Dehnung des Metalls eine winzige Spannung erzeugt.
- **Der 24-Bit-Verstärker (HX711):** Da das Brückensignal viel zu klein für die MCU ist, verstärkt der HX711 es (Gain `128`) und wandelt es in eine 24-Bit-Digitalzahl um.

**So wird das Gewicht berechnet:** Zuerst liest der K-Comp die leere Waage, um den Nullpunkt zu speichern (*Tara-Offset*). Legst du ein Objekt auf die Platte, zieht die Bibliothek den Tara-Offset ab und teilt die Differenz durch den Skalierungsfaktor: `Gewicht (g) = (Rohwert − Tara-Offset) / Skalierungsfaktor`.
