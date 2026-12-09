---
docQuality: reviewed
sourceHash: ddaf6c8f
friendlyName: Winkel-Servomotor (0–180°)
subtitle: Positions-Mikroservo (0°–180°)
maxReason: Bis zu 3 Servos passen gut zu den PWM-Pins und dem 5V-USB-Stromlimit.
howToConnect: Orange → beliebiger PWM-Pin (~D9, ~D3, ~D5, ~D6, ~D10 oder ~D11), Rot → 5V, Braun → GND. Bei Nutzung von ~D9 muss DIP S1-6 (Summer) AUS sein.
summary: Der SG90 Mikro-Servo ist ein kleiner, leichter Motor für präzise Bewegungen. Anders als ein normaler Gleichstrommotor, der frei dreht, kann man einem Servo genau sagen, wohin er zeigen oder wie schnell er drehen soll. Sie werden von Roboterarmen bis zu Antriebsrädern eingesetzt.
ideas:
  - Roboterarm / Schwenk-Neige-Kopf (2–3 Servos)
  - Automatischer Schranken oder Süßigkeiten-Spender
  - Analoge Zeigeranzeige
flowDir: out
flow:
  - MCU
  - Orange Signalleitung
  - Interne Servo-Regelung
  - DC-Motor & Getriebe
  - Mechanische Drehung
flowNote: Die Pulsdauer (544–2400 µs alle 20 ms) bestimmt Winkel oder Drehgeschwindigkeit.
hardwarePitfalls:
  - critical: Blockierte oder mehrere SG90 ziehen Spitzen von 500–700 mA und können die MCU am USB-Port neu starten; ab 2 Servos eigene 5V-Quelle mit gemeinsamem GND nutzen.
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
