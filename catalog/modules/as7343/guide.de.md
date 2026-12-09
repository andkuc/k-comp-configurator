---
docQuality: reviewed
sourceHash: 7864c6d5
friendlyName: Lichtspektrum-Sensor
subtitle: 14-Kanal-Spektralsensor (380–1000 nm)
maxReason: Feste I²C-Adresse 0x39.
howToConnect: Verbinde VIN, GND, SCL und SDA mit einem beliebigen K-Comp I²C-Header (H1–H3).
summary: Der AS7343 Spektralsensor ist ein Licht- und Farbsensor. Anders als eine Kamera, die nur Rot, Grün und Blau sieht, erkennt er 14 spezifische Lichtwellenlängen – vom unsichtbaren Ultraviolett (UV) bis zum Nahen Infrarot (NIR). Damit lässt sich der physikalische „Fingerabdruck“ des von einem Objekt reflektierten Lichts analysieren.
ideas:
  - Pflanzengesundheits- & Blattanalyse
  - Getränke- oder Süßigkeiten-Farbsortierer
  - LED-Lampen-Spektrumtester
flowDir: in
flow:
  - Licht
  - Optische Filter
  - Fotodioden
  - I2C-Bus
  - MCU
flowNote: 18-Kanal-Auto-SMUX liest 11 sichtbare Bänder (405–745 nm), Clear-Licht und 855-nm-NIR aus.
hardwarePitfalls:
  - warning: Glänzende Objekte direkt an der Linse reflektieren die weiße LED direkt zurück und blenden den Sensor; Objekte leicht schräg in 2–3 cm Abstand halten.
  - warning: Der AS7343 hat die feste I2C-Adresse 0x39; ohne Multiplexer kann nur ein Modul direkt am selben I2C-Bus hängen.
---

Der Sensor enthält ein Raster aus Fotodioden. Über diesen Dioden sitzen optische Filter (wie winzige Glasfenster), die nur ganz bestimmte Lichtfarben durchlassen.

- **Auto-Multiplexing:** Weil der Chip so viele „Fenster“ hat, schaltet er seine interne Verdrahtung blitzschnell um, um alle Farben nacheinander auszulesen.
- **Die Taschenlampe:** Auf dem Modul sitzt zusätzlich eine helle weiße LED. Indem reines weißes Licht auf ein Objekt gestrahlt und das zurückgeworfene Licht gemessen wird, lässt sich die Farbe des Objekts bestimmen.
