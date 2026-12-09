---
docQuality: reviewed
sourceHash: f8e6cdfe
friendlyName: Vibrationsmotor
subtitle: 9000-RPM Münz-Vibrationsmodul (MOSFET)
maxReason: Bis zu 2 Motoren (z. B. Links/Rechts-Feedback) an PWM-Pins innerhalb sicherer Stromgrenzen.
howToConnect: VCC→5V, GND→GND und IN → beliebiger PWM-Pin (~D9, ~D3, ~D5, ~D6, ~D10 oder ~D11).
summary: Das Vibrationsmodul ist ein winziger Gleichstrommotor mit einem exzentrischen Gewicht (Unwucht) auf der Welle. Wenn der Motor dreht, bringt das ungleichmäßige Gewicht das gesamte Modul kräftig zum Vibrieren. Es ist genau dieselbe Technik, die in Gamecontrollern und Smartphones für haptisches Feedback steckt.
ideas:
  - Lautloser tragbarer Timer / Wecker
  - Links/Rechts-Vibrations-Navigator (mit 2 Motoren!)
  - Treffer- / Kollisions-Feedback für Spiele
flowDir: out
flow:
  - MCU
  - PWM-Steuersignal (Digital-Pin)
  - Breakout-Platine (Transistor)
  - 5V Motorleistung
  - Vibrationsmotor
flowNote: Schnelles Ein-/Ausschalten von 5V per PWM steuert über den Schalttransistor die Drehzahl des Exzentermotors.
hardwarePitfalls:
  - warning: PWM-Werte unter ca. 80–100 lassen den Motor oft nur brummen, da das Drehmoment die Haftreibung des Unwuchtgewichts nicht überwindet.
  - critical: Einen nackten DC-Vibrationsmotor niemals direkt an einen MCU-Pin anschließen; immer das Transistor-Breakout zum Schutz vor Überstrom und Induktionsspitzen nutzen.
---

- **Das Breakout-Board (Schutzschaltung):** Wenn der Motor läuft, zieht er relativ viel Strom, und beim Abschalten entsteht eine Gegeninduktions-Spannungsspitze. Würdest du den Motor direkt an den Mikrocontroller anschließen, würde der Pin sofort zerstört werden. Deshalb sitzt ein **Transistor** auf dem Modul: Er wirkt wie ein elektronisches Schleusentor, über das die **MCU** den Motorstrom sicher schalten kann.
- **PWM (Pulsweitenmodulation):** Um die Vibrationsstärke zu regeln, senken wir nicht die Spannung. Stattdessen schalten wir die `5V`-Versorgung hunderte Male pro Sekunde (`~490–980 Hz`) EIN und AUS. Über die Breite dieser EIN-Impulse steuern wir die Drehzahl des Motors.
