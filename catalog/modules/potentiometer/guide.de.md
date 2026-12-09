---
docQuality: reviewed
sourceHash: a173a362
friendlyName: Drehpotentiometer
subtitle: 10-kΩ-Linear-Spannungsteiler (Analog)
maxReason: Bis zu 3 Drehpotentiometer (begrenzt durch freie ADC-Kanäle).
howToConnect: Außenpins an VCC (Board-Logikspannung) und GND, mittleren Schleifer (SIG) an einen analogen ADC-Pin.
summary: Lineares 10-kΩ-Drehpotentiometer als stufenloser Spannungsteiler von 0 V bis VCC.
ideas:
  - LED-Dimmer
  - Servo-Winkelregler
  - Schwellwert-Einsteller
flowDir: in
flow:
  - Drehwinkel
  - 10-kΩ-Spannungsteiler
  - 0..VCC Analog
  - MCU-ADC
flowNote: VCC immer mit der Logikspannung des Boards versorgen (3,3 V am ESP32-S3, 5 V am ATmega328P).
hardwarePitfalls:
  - warning: VCC passend zur MCU-Logikspannung wählen (3,3 V am ESP32-S3, 5 V am ATmega328P), damit die Schleiferspannung das ADC-Limit nicht überschreitet.
  - tip: Am ESP32-S3 bevorzugt ADC1-Pins (GPIO1–GPIO10) nutzen, damit Messungen auch bei aktivem Wi-Fi laufen.
  - tip: Bei leichtem ADC-Rauschen (±2–4 Schritte) einen gleitenden Mittelwert oder EMA-Filter einsetzen.
---

Ein Drehpotentiometer ist ein verstellbarer Spannungsteiler: Ein Schleifer fährt entlang einer 10-kΩ-Widerstandsbahn zwischen VCC und GND und liefert eine stufenlose Analogspannung von 0 V bis VCC für den ADC des Mikrocontrollers.
