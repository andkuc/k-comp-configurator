---
docQuality: reviewed
sourceHash: 3c55acb6
friendlyName: 433-MHz-Funkempfänger
subtitle: MX-RM-5V ASK 433-MHz-Empfänger
maxReason: RadioHead RH_ASK nutzt Timer1 mit einer Empfänger-Instanz pro Board.
shortWarn: 17,3 cm Draht an das ANT-Pad für sauberen Empfang.
protoNote: Ins rote Prototyping-Steckfeld stecken für sauberen Pin-Zugang und stabile Antenne.
howToConnect: VCC→5V, GND→GND und DATA → beliebiger freier Digital-Pin (z. B. D2 oder D8).
summary: Empfängt 433-MHz-Funkpakete von einem 433-MHz-Funksender auf einem zweiten K-Comp oder einfachen Funk-Handsender.
ideas:
  - Funk-Alarmempfänger mit OLED + Summer
  - Ferngesteuerter Garagentor-Servo
  - Innenanzeige für Außensensor
flowDir: in
flow:
  - 433-MHz-Funkwellen
  - 17,3-cm-Antenne
  - RF-Empfänger + Amp
  - Digitaler DATA-Pin
  - K-Comp V2 (RH_ASK)
flowNote: "Digitaleingang (Einweg): DATA an einen freien Digital-Pin anschließen; die beiden mittleren DATA-Pins sind intern verbunden."
hardwarePitfalls:
  - tip: 17,3 cm geraden Draht als Antenne am ANT-Pad anlöten.
  - warning: Nutzt Timer1 (bei Kombination mit Servos am selben Board auf mögliches Zittern achten).
  - tip: Empfänger möglichst etwas entfernt von Motoren oder Displays platzieren, da Schaltstörungen die 433-MHz-Reichweite mindern können.
---

Dieser 433,92-MHz-ASK/OOK-Empfänger lauscht dauerhaft auf Funkpakete eines 433-MHz-Senders. Sein abgestimmter Schwingkreis und Verstärker erkennen den an der Antenne empfangenen 433-MHz-Träger und wandeln ihn in digitale HIGH/LOW-Pulse am DATA-Pin um. Da Funkrauschen im Ruhezustand ständig Zufallspulse erzeugt, wartet die RH_ASK-Bibliothek gezielt auf eine gültige Präambel samt Prüfsumme, bevor sie eine Nachricht ausgibt.
