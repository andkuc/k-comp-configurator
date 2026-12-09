---
docQuality: reviewed
sourceHash: 0df21639
friendlyName: Lichtsensor (Lux)
subtitle: Umgebungshelligkeit in Lux (BH1750)
maxReason: Hardware unterstützt bis zu 2 Module über die I²C-Adressen 0x23 (ADDR=GND) und 0x5C (ADDR=VCC).
howToConnect: Verbinde VCC, GND, SCL und SDA mit einem K-Comp I²C-Header (H1–H3). ADDR bleibt unbeschaltet.
summary: Der GY-302 (mit dem BH1750-Chip) ist ein digitaler Umgebungslichtsensor, der die Lichtintensität in Lux misst. Dank umschaltbarer Auflösung kannst du zwischen Standardmessung, hoher Präzision für dunkle Umgebungen oder schnellen Messungen mit gröberer Auflösung wählen.
ideas:
  - Automatisches Nachtlicht
  - Automatische Display-Helligkeit
  - Laser-Lichtschranken-Alarm
flowDir: in
flow:
  - Umgebungslicht
  - BH1750-Sensor
  - I2C-Daten
  - MCU
flowNote: Eine integrierte Fotodiode und ein 16-Bit-ADC wandeln Umgebungslicht direkt in Lux um.
hardwarePitfalls:
  - warning: Standard-I2C-Adresse ist 0x23 (ADDR LOW/offen); liegt ADDR auf HIGH, wechselt die Adresse auf 0x5C.
  - tip: GY302_MODE_HIGH erhöht die Auflösung auf 0,5 lx für dunkle Räume, halbiert aber den maximalen Messbereich (~27.306 lx).
---

Stell dir den GY-302 wie ein mikroskopisch kleines Solarpanel kombiniert mit einem Eimer und einer Stoppuhr vor.

- **Die Fotodiode (Licht einfangen):** Im Chip sitzt ein Halbleiter namens Fotodiode. Treffen Photonen auf diese Diode, wandelt sie die Lichtenergie in einen winzigen elektrischen Strom um. Je heller der Raum, desto stärker der Strom.
- **Der ADC (Licht zählen):** Ein interner Analog-Digital-Wandler (ADC) sammelt diesen Strom über eine festgelegte Zeitspanne und wandelt das Ergebnis in eine 16-Bit-Rohzahl um.
- **Die Mathematik (Lux-Umrechnung):** Um diese Rohzahl in einen echten Lux-Wert umzurechnen, teilt der Standard-Umrechnungsfaktor durch `1.2` (und im `GY302_MODE_HIGH` zusätzlich durch `2`).
