---
docQuality: reviewed
sourceHash: f8454df5
friendlyName: 433-MHz-Funkempfänger (in Arbeit)
subtitle: MX-RM-5V ASK 433-MHz-Empfänger, noch nicht unterstützt
maxReason: "In Arbeit: ein Empfänger pro Projekt."
shortWarn: "In Arbeit: Für dieses Modul gibt es noch keine Bibliothek, der Sketch kann noch nichts empfangen. Verdrahtung und Shield stimmen bereits."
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
  - MCU (Bibliothek in Arbeit)
flowNote: "Digitaleingang (Einweg): DATA an einen freien Digital-Pin anschließen; die beiden mittleren DATA-Pins sind intern verbunden."
hardwarePitfalls:
  - critical: "In Arbeit: Für dieses Modul gibt es noch keine Bibliothek. Der Sketch richtet nur den DATA-Pin ein und empfängt nichts."
  - tip: 17,3 cm geraden Draht als Antenne am ANT-Pad anlöten.
  - tip: Empfänger möglichst etwas entfernt von Motoren oder Displays platzieren, da Schaltstörungen die 433-MHz-Reichweite mindern können.
---

Dieser 433,92-MHz-ASK/OOK-Empfänger lauscht dauerhaft auf Funkpakete eines 433-MHz-Senders. Sein abgestimmter Schwingkreis und Verstärker erkennen den an der Antenne empfangenen 433-MHz-Träger und wandeln ihn in digitale HIGH/LOW-Pulse am DATA-Pin um. Da Funkrauschen im Ruhezustand ständig Zufallspulse erzeugt, muss eine Bibliothek auf eine gültige Präambel samt Prüfsumme warten, bevor sie eine Nachricht ausgibt. Diese Bibliothek gibt es im Konfigurator noch nicht.
