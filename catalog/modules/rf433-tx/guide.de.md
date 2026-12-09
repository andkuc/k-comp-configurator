---
docQuality: reviewed
sourceHash: 6f7934b4
friendlyName: 433-MHz-Funksender
subtitle: FS1000A ASK 433-MHz-Sender
maxReason: RadioHead RH_ASK nutzt Timer1 mit einer Sender-Instanz pro Board.
shortWarn: 17,3 cm Draht an das ANT-Pad anlöten für Reichweite > 1 m.
protoNote: Ins rote Prototyping-Steckfeld stecken für sauberen Pin-Zugang und aufrechte Antenne.
howToConnect: VCC→5V, GND→GND und DATA → beliebiger freier Digital-Pin (z. B. D12 oder D8).
summary: Sendet drahtlose 433-MHz-Funkpakete an einen 433-MHz-Empfänger auf einem zweiten Board — funktioniert auch durch Wände ohne Sichtverbindung!
ideas:
  - Drahtlose Türklingel
  - Funk-Außen-Wettersensor
  - Einfache RC-Auto-Fernsteuerung
flowDir: out
flow:
  - K-Comp V2 (RH_ASK)
  - Digitaler DATA-Pin
  - 433-MHz-SAW-Oszillator
  - 17,3-cm-Drahtantenne
  - 433-MHz-Funkwellen
flowNote: "Digitalausgang (Einweg): DATA an einen freien Digital-Pin; eine 17,3 cm lange Drahtantenne erhöht die Reichweite enorm."
hardwarePitfalls:
  - tip: Einen 17,3 cm langen geraden Draht am ANT-Pad anbringen — ohne Antenne liegt die Reichweite unter 1 Meter!
  - tip: "Einweg-Funk: zusammen mit einem 433-MHz-Empfänger auf einem zweiten K-Comp verwenden."
  - tip: Pakete kurz halten (z. B. 1–16 Byte); RH_ASK nutzt intern Timer1 (daher nicht zusammen mit SG90-Servos auf demselben Board kombinieren).
---

Dieses kompakte FS1000A-Modul ist ein 433,92-MHz-ASK/OOK-Funksender (On-Off-Keying) mit einem präzisen SAW-Resonator. Schaltet das K-Comp den DATA-Pin auf HIGH, sendet der Oszillator ein 433-MHz-Funksignal über die Antenne; bei LOW verstummt der Träger. Die Bibliothek (RH_ASK) verpackt deine Daten mit synchronisierten Bit-Mustern und Prüfsumme, sodass ein 433-MHz-Empfänger kurze Nachrichten zuverlässig dekodiert.
