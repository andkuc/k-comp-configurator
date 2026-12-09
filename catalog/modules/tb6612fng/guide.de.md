---
docQuality: reviewed
sourceHash: bd19b8cf
friendlyName: Dual-Motortreiber-Shield
subtitle: I²C Dual-DC-Motortreiber-Shield
maxReason: Unterstützt bis zu 2 Shields (0x30 + 0x2F über AD0-Lötbrücke) für 4WD-Roboter.
shortWarn: "3,3V-Logik + RST→RESET. Externe 6–12V-Batterie an VM. (2. Shield: AD0 brücken → 0x2F)"
howToConnect: Verbinde 3V3 → K-Comp 3.3V (NICHT 5V!), RST → K-Comp RESET sowie GND/D1(SCL)/D2(SDA) mit einem I²C-Header. Motoren über eine externe 6–12V-Batterie an den VM/GND-Klemmen versorgen.
summary: Mit dem I²C Dual-Motortreiber-Shield (HW-648 V1.0.1) steuerst du bis zu zwei Gleichstrommotoren (oder vier Motoren durch Kaskadieren zweier Shields). Du kannst Tempo, Drehrichtung, Bremsmodus sowie zeit- und winkelgesteuerte Bewegungen mit einfachen Befehlen festlegen.
ideas:
  - 2WD- oder 4WD-Roboterauto
  - Ferngesteuerter Rover
  - Motorisiertes Mini-Förderband
flowDir: out
flow:
  - MCU
  - I2C-Bus (0x30)
  - STM32-Übersetzer
  - TB6612FNG H-Brücken
  - Externe Versorgung (VM)
  - Motoren A & B
flowNote: Der STM32 auf dem Shield decodiert I2C-Befehle und steuert beide TB6612FNG-H-Brücken aus der externen VM-Quelle.
hardwarePitfalls:
  - critical: VM niemals vom 5V-Pin der MCU versorgen; Anlaufstromspitzen starten das Board neu. Immer eigenen 5–15-V-Akkupack oder Netzteil mit gemeinsamem GND nutzen.
  - critical: Die Logikversorgung (+3V3) darf nur 3,3V erhalten — niemals 5V oder VM an den 3V3-Pin legen.
  - warning: Auf der Rückseite des Shields prüfen, dass der mittlere STBY-Pad mit I2C gebrückt und die RST-Lötbrücke geschlossen ist.
---

Ein Mikrocontroller-Pin liefert nur winzige Ströme — viel zu wenig für einen Motor. Dieses Shield löst das Problem mit zwei Chips im Zusammenspiel:

- **Der I²C-Übersetzer (STM32-Chip):** Ein kleiner Mikrocontroller sitzt direkt auf dem Shield. Er empfängt I²C-Befehle von der **MCU** und erzeugt lokal die Richtungs- und Geschwindigkeitssignale.
- **Die Doppel-H-Brücke (TB6612FNG):** Im Treiber-IC stecken zwei H-Brücken (**Kanal A** und **Kanal B**). Der Chip kann die Polarität für Vorwärts- (Uhrzeigersinn) oder Rückwärtslauf umkehren und taktet die Leistung schnell (`PWM`), um die Geschwindigkeit zu regeln.
- **So funktioniert die Winkelsteuerung:** Anders als ein Servo hat ein DC-Motor keinen Winkelsensor. Die Bibliothek schätzt Drehungen aus einer Kalibrierung (`setMotorTurnCalibration()` oder `setMotorRPM()`), lässt den Motor laufen und bremst ihn in `updateMotors()` automatisch ab, sobald die Zeit abgelaufen ist.
