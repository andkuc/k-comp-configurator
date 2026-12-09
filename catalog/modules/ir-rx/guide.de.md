---
docQuality: reviewed
sourceHash: 0d33ea32
friendlyName: Infrarot-Fernbedienungs-Empfänger
subtitle: 38-kHz Infrarot-Demodulator (NEC)
maxReason: Nutzt einen Hardware-Interrupt (D2 oder ~D3) mit einer Hintergrund-ISR.
howToConnect: "VCC→5V, GND→GND und OUT zwingend an einen Hardware-Interrupt-Pin: D2 (INT0) oder ~D3 (INT1)."
summary: Die 21-Tasten-Fernbedienung ist ein klassischer kabelloser Sender, der Befehle über unsichtbares Infrarotlicht (IR) überträgt. Das IR-Empfängermodul dient als „Auge“ für die MCU, erkennt diese schnellen Lichtblitze und übersetzt sie in nutzbare digitale Befehle.
ideas:
  - Ferngesteuerter Roboter oder Servo
  - Drahtlose Menüsteuerung am OLED
  - Klassen-Quiz-Buzzer per Fernbedienung
flowDir: in
flow:
  - IR-Licht (38 kHz)
  - IR-Empfänger
  - Hardware-Interrupt (D2/D3)
  - MCU
flowNote: Demodulierte 38-kHz-NEC-Pulse lösen Hardware-Interrupts auf fallender Flanke aus, sodass Befehle im Hintergrund dekodiert werden.
hardwarePitfalls:
  - critical: Externe Hardware-Interrupts gibt es auf dem ATmega328P NUR an Digital-Pin D2 (INT0) und D3 (INT1); andere Pins dekodieren nichts.
  - warning: Auf K-Comp V2 teilt sich D3 die Leitung mit dem Start-Taster bei DIP S1-4 ON — bevorzuge D2 oder schalte DIP S1-4 auf OFF.
---

Das System kommuniziert über das weit verbreitete **NEC-Protokoll**.

- **Trägerwelle (`38 kHz`):** Damit Sonnenlicht oder Raumlampen den Empfänger nicht verwirren, blinkt die IR-LED der Fernbedienung extrem schnell (`38.000`-mal pro Sekunde). Der Empfänger ist exakt auf diese Frequenz abgestimmt.
- **Pulsabstands-Kodierung:** Die Fernbedienung überträgt Daten über Pausen. Ein kurzer Abstand zwischen Blitzen (`~1,1 ms`) steht für `0`, ein langer Abstand (`~2,2 ms`) für `1`.
- **Hintergrund-Interrupts:** Der Empfänger liefert diese Pulse an einen speziellen Hardware-Pin des Mikrocontrollers, der einen „Interrupt“ auslösen kann — so werden die Daten im Hintergrund erfasst, ohne die Hauptschleife zu blockieren (und ganz ohne Hardware-Timer).
