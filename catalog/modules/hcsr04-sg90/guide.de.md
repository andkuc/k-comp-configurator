---
docQuality: reviewed
sourceHash: 1876db40
friendlyName: Drehbarer Ultraschall-Radar
subtitle: Schwenkbarer Ultraschall-Abstandsscanner
maxReason: Belegt 2 Digital-Pins + 1 PWM-Pin für einen einzelnen Radar-Turm.
howToConnect: HC-SR04 VCC/GND + TRIG/ECHO an Digital-Pins anschließen, SG90-Servo an einen PWM-Pin (~D9) + 5V/GND.
summary: Der SG90 Mikro-Servo ist ein kleiner, leichter Motor für präzise Bewegungen. Anders als ein normaler Gleichstrommotor, der frei dreht, kann man einem Servo genau sagen, wohin er zeigen oder wie schnell er drehen soll. Sie werden von Roboterarmen bis zu Antriebsrädern eingesetzt.
ideas:
  - 180°-Sonar-Radar am OLED
  - Autonomer Hindernis-Scanner für Roboter
  - Bewegungswinkel-Tracker
flowDir: out
flow:
  - MCU
  - Orange Signalleitung
  - Interne Servo-Regelung
  - DC-Motor & Getriebe
  - Mechanische Drehung
flowNote: Die Pulsdauer (544–2400 µs alle 20 ms) bestimmt Winkel oder Drehgeschwindigkeit.
hardwarePitfalls:
  - critical: Ein blockierter SG90 zieht bis zu 600 mA und kann die MCU am USB-Port neu starten. Dann hilft eine eigene Batterie — 4 AA-Zellen (4,8–6 V) mit gemeinsamem GND. Ab Intermediate fügt sie ein Knopf in der Modulkarte hinzu.
  - critical: Nimm für den SG90 nie mehr als 4 AA-Zellen (6 V), und verbinde ihr Plus nie mit 5V am Board.
  - warning: Das Überdrücken der 0°/180°-Anschläge beschädigt das Kunststoffgetriebe.
---

### ⚡ Elektrische Erklärung

Servos werden alle `20ms` (`50 Hz`) über einen bestimmten elektrischen Impuls gesteuert, ähnlich einem **PWM-Signal**.

- **Adern:** Der Servo hat üblicherweise drei Leitungen: **Braun (GND/0V)**, **Rot (Strom/5V)** und **Orange (Steuersignal)**.
- **Signal:** Die **MCU** sendet Impulse über die orange Leitung (`544–2400 µs`). Die Dauer (Breite) dieses Impulses sagt dem Servo, welchen Winkel er halten oder wie schnell er drehen soll.

### 🔄 Zwei Arten von Servos

Die Bibliothek unterstützt zwei unterschiedliche Verhaltensweisen:

1. **Standard-Positionier-Servo (`180°`):** Fährt auf einen bestimmten Winkel zwischen `0°` und `180°` und hält diese Position. Ideal für Gelenke, Riegel oder Lenkungen.
2. **Endlos-Servo (`360°`):** Dreht sich dauerhaft wie ein Rad. Du steuerst **Geschwindigkeit** und **Richtung**, nicht die Position.
