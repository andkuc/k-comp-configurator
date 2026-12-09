---
docQuality: reviewed
sourceHash: b5e2ab11
friendlyName: Luftqualitäts-Gassensor
subtitle: NH3, NOx, CO2, Benzol & Rauch
maxReason: Interner Heizer zieht ~150 mA und am K-Comp gibt es nur 2 freigebbare Analog-Pins (A3, A0).
howToConnect: VCC→5V, GND→GND und AO (Analog-Ausgang) → A3 (oder A0 bei DIP S1-3 Potentiometer AUS). DO bleibt frei.
summary: "Die MQ-Serie umfasst chemische Sensoren zur Erkennung bestimmter Gasarten und Luftbelastungen. Alle nutzen denselben Hardware-Aufbau und sind in einer gemeinsamen Bibliothek zusammengefasst (bis zu 4 gleichzeitige Sensoren, darunter MQ-2, MQ-3, MQ-7 und MQ-135). MQ-2 (Rauch & Brenngase): Erkennt Rauch, Butan und Propan. Ideal für einen Alarm. MQ-3 (Alkoholdampf): Erkennt Ethanol- und Alkoholdämpfe. Ideal für einen „Alkoholtester“. MQ-135 (Luftqualität): Erkennt flüchtige organische Verbindungen (VOCs) und verbrauchte Atemluft. Er beantwortet die einfache Frage: „Ist die Luft frisch oder müssen wir ein Fenster öffnen?“"
ideas:
  - Klassenraum-Lüftungsampel („Fenster auf!“)
  - Luftgüte-Balkenanzeige am OLED
  - Parfüm- / Deo-Detektor
flowDir: in
flow:
  - Belastete Luft
  - Chemische Schicht
  - Widerstandsabfall
  - ADC
  - MCU
flowNote: Beheizte Zinndioxid-Schicht senkt ihren Widerstand bei Kontakt mit Zielgasen.
hardwarePitfalls:
  - critical: Die interne 5-V-Heizung erreicht bis zu 200 °C und braucht mindestens 20 Minuten zum Stabilisieren.
  - warning: Jeder MQ-Sensor zieht ~800 mW (~160 mA bei 5 V) zum Heizen; mehrere Sensoren ausreichend versorgen.
  - warning: Kalibrierung in verbrauchter Luft macht schlechte Luft zum neuen 0%-Wert — immer an frischer Luft kalibrieren.
---

Unter der Metallkappe eines MQ-Sensors befinden sich ein kleines Heizelement und eine chemische Beschichtung. Treffen Zielgase auf die heiße Schicht, sinkt der elektrische Widerstand des Sensors.

**Diese Sensoren müssen HEISS werden, um richtig zu funktionieren.** Nach dem Einschalten driften die Werte, bis die Heizung ihre Betriebstemperatur erreicht hat (bis zu `200°C`).
