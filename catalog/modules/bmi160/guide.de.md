---
docQuality: reviewed
sourceHash: 3a5f057d
friendlyName: Bewegungs- & Neigungssensor (IMU)
subtitle: 6-Achsen-Gyroskop & Beschleunigungssensor
maxReason: Standard-I²C-Adresse 0x69 (kollidiert mit SPS-30, außer SAO→GND).
shortWarn: 3V3-Pin zwischen VIN & GND überspringen! 5V unbedingt an VIN.
protoNote: Steckt direkt im roten Prototyping-Steckfeld für stabile Bewegungsmessung (3V3-Pin auslassen!).
howToConnect: "Passt ideal ins rote Prototyping-Steckfeld! Verbinde VIN→5V, GND→GND, SCL→SCL, SDA→SDA an H1–H3. WICHTIG: Den 3V3-Pin direkt neben VIN überspringen!"
summary: "Der BMI160 ist eine „6-Achsen“-Inertialmesseinheit (IMU). Er vereint zwei Sensoren in einem winzigen Gehäuse: einen 3-Achsen-Beschleunigungssensor (Schwerkraft und Neigung) sowie ein 3-Achsen-Gyroskop (Drehgeschwindigkeit). Damit erkennst du, ob das Gerät gekippt, geschüttelt oder gedreht wird, und erhältst die Winkel für X, Y und Z."
ideas:
  - Kipp-gesteuertes Kugellabyrinth am OLED
  - Digitale Wasserwaage
  - Schrittzähler / Schüttel-Würfel
flowDir: in
flow:
  - Bewegung
  - BMI160-Chip
  - Analogspannung / ADC
  - I2C-Daten
  - MCU
flowNote: Die Schwerkraft verankert Pitch & Roll digital; Yaw wird numerisch aus gyroZ integriert.
hardwarePitfalls:
  - warning: Standard-I2C-Adresse ist 0x69 (SDO offen/HIGH); Module mit SDO auf LOW nutzen 0x68.
  - warning: Die Schwerkraft erkennt kein flaches Drehen, daher driftet Yaw (angleZ) langsam und braucht schnelle Abfragen (<= 50 ms).
---

- **Beschleunigungssensor:** Misst die Schwerkraft (`9,81 m/s²`). Anhand der Richtung der Erdanziehung berechnet der Chip **Pitch** und **Roll**.
- **Gyroskop:** Misst, wie schnell sich das Gerät in Grad pro Sekunde dreht. Anders als der Beschleunigungssensor interessiert es sich nicht für die Schwerkraft, sondern nur für Drehbewegungen.
- **Kommunikation:** Er nutzt das **I²C-Protokoll** und teilt sich die Leitungen `SDA` und `SCL` mit dem Display.
