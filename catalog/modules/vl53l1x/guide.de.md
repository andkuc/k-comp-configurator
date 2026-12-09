---
docQuality: reviewed
sourceHash: b6ded355
friendlyName: Laser-Abstandssensor
subtitle: Time-of-Flight Laser-Distanzmesser (bis 400 cm)
maxReason: Standard-I²C-Adresse 0x29 (kollidiert mit TCS34725).
howToConnect: Verbinde VIN, GND, SDA und SCL mit einem K-Comp I²C-Header (H1–H3). INT und SHUT bleiben unbeschaltet.
summary: Der TOF400C ist ein Langstrecken-Abstandssensor auf Basis des VL53L1X-Chips. Er arbeitet wie ein LIDAR (Light Detection and Ranging)-System und misst Entfernungen bis 400 cm mit mm-Auflösung.
ideas:
  - Laser-Maßband am OLED
  - Personenzähler am Türrahmen
  - Roboter-Hinderniserkennung
flowDir: in
flow:
  - Infrarot-Laser
  - Zielobjekt
  - SPAD-Empfänger
  - I2C-Daten
  - MCU
flowNote: Die Laufzeit des 940-nm-Klasse-1-Lasers (~10 ns bei 1,5 m) wird mit dynamischer SPAD-Auswahl in mm berechnet.
hardwarePitfalls:
  - critical: Schutzfolie oder schlecht sitzende schwarze Kappe über der Optik entfernen; streift der Laser den Kunststoff, entsteht optisches Übersprechen („20-cm-Wand“).
  - warning: Direktes Sonnenlicht blendet den 940-nm-SPAD-Empfänger (im Freien TOF400C_MODE_SHORT nutzen), und Ziele unter 40 mm liegen im Totbereich.
---

Anders als Ultraschallsensoren (z. B. *HC-SR04*), die Schall verwenden, ist dies ein optischer *Time-of-Flight (ToF)*-Sensor.

- **Der Laser:** Er feuert extrem kurze Pulse unsichtbaren, augensicheren `940-nm`-Infrarot-Laserlichts ab (Laserklasse 1).
- **Die Stoppuhr:** Ein hochempfindliches *SPAD (Single Photon Avalanche Diode)*-Array erkennt das vom Objekt reflektierte Licht. Aus den Nanosekunden der Lichtlaufzeit berechnet der Chip die exakte Distanz!
- **Beispiel:** Hältst du deine Hand `1,5 m` vor den Sensor, legt der Laserpuls insgesamt `3,0 m` zurück. Die Laufzeit beträgt rund `10 ns`.
