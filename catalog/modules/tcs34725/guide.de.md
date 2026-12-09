---
docQuality: reviewed
sourceHash: 723aae06
friendlyName: RGB-Farbsensor
subtitle: RGB- & Helligkeits-Farbsensor
maxReason: Feste I²C-Adresse 0x29 (nicht änderbar).
howToConnect: Verbinde VIN, GND, SCL und SDA mit einem K-Comp I²C-Header (H1–H3). LED, INT und 3V3 bleiben frei.
summary: Das TCS34725-Modul ist ein optischer Sensor, der die Zusammensetzung von Licht misst. Anders als ein einfacher Lichtsensor (der nur hell vs. dunkel unterscheidet) enthält dieser Chip ein Raster aus mikroskopisch kleinen Fotodioden mit physischen roten, grünen und blauen Glasfiltern.
ideas:
  - M&M- / Smarties-Farbsortierer
  - Farben-Quizspiel
  - Linien- oder Farbzonen-Roboter
flowDir: in
flow:
  - Objekt
  - Reflektiertes Licht
  - RGB-Filter
  - ADC
  - I2C-Bus
  - MCU
flowNote: RGBC-Fotodioden mit IR-Sperrfilter messen das von der weißen Onboard-LED reflektierte Licht.
hardwarePitfalls:
  - warning: Sind Farbwerte zufällig oder nahe Null, ist das Objekt zu weit weg; halte Objekte 5 bis 15 mm über die schwarze Sensorlinse.
  - warning: Der TCS34725 nutzt die feste I2C-Adresse 0x29; achte auf mögliche Konflikte mit ToF-Lasersensoren am selben Bus.
---

- **Der „Kameraverschluss“ (Integrationszeit):** Der Sensor arbeitet wie eine Digitalkamera. Um eine Farbe zu messen, öffnet er einen elektronischen „Verschluss“, sammelt Licht für eine festgelegte Zeitspanne (z. B. `100 Millisekunden`) und schließt ihn wieder.
- **Aktives Messen (Die weiße LED):** Um die Farbe eines festen Objekts (z. B. eines Lego-Steins) zu erkennen, beleuchtet der Sensor das Objekt mit rein weißem Licht und misst, welche Farben zurück in die Linse reflektiert werden.
