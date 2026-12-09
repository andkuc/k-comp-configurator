---
docQuality: reviewed
sourceHash: cdef12eb
friendlyName: NFC / RFID-Kartenleser
subtitle: 13,56-MHz RFID- / NFC-Leser & Schreiber
maxReason: Feste I²C-Adresse 0x24 (~16 B SRAM mit dem K-Comp-v2-Treiber).
shortWarn: "Modus-DIP am Modul für I²C: SW1=ON, SW2=OFF."
howToConnect: Stelle den kleinen Modus-Schalter auf der roten Platine auf I²C (SW1 = ON, SW2 = OFF) und verbinde VCC, GND, SDA und SCL mit einem I²C-Header (H1–H3).
summary: Der PN532-Controller ist ein NFC-Schreib- und Lesegerät (Near Field Communication). Damit kannst du Daten — wie Text, Zahlen oder eindeutige Seriennummern (UIDs) — auf Plastikkarten oder Schlüsselanhänger-Tags speichern und auslesen.
ideas:
  - Elektronisches Spind- oder Türschloss
  - Anwesenheits-Scanner im Labor
  - NFC-Jukebox oder Spielfiguren-Erkennung
flowDir: bi
flow:
  - NFC-Tag (Passiv)
  - 13,56-MHz-Magnetfeld
  - PN532-Antenne & Chip
  - I2C-Bus (0x24)
  - MCU
flowNote: Der PN532 versorgt passive NFC-Tags über ein 13,56-MHz-Feld und tauscht 16-Byte-Slots per I2C aus.
hardwarePitfalls:
  - critical: Die Modus-DIP-Schalter am PN532 MÜSSEN auf I2C stehen (Schalter 1 = ON, Schalter 2 = OFF); sonst erkennt die MCU den PN532 nicht.
  - critical: Niemals MIFARE-Classic-Slot 0 (UID) oder Sektortrailer 3, 7, 11, 15, ... beschreiben — überschriebene Schlüssel sperren den Sektor dauerhaft.
---

Das Modul besitzt einen eigenen Prozessor und eine integrierte Kupferantenne.

- **Magnetfeld:** Im Betrieb erzeugt es ein `13,56-MHz`-Magnetfeld.
- **Passive Energieversorgung:** NFC-Tags enthalten keine Batterie. Sobald ein Tag in das Feld gelangt, gewinnt er Energie aus dem Magnetfeld, startet seinen internen Mikrochip und antwortet dem Modul.
