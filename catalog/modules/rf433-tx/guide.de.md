---
docQuality: reviewed
sourceHash: 3de6a683
friendlyName: 433-MHz-Funksender (in Arbeit)
subtitle: FS1000A ASK 433-MHz-Sender, noch nicht unterstützt
maxReason: "In Arbeit: ein Sender pro Projekt."
shortWarn: "In Arbeit: Für dieses Modul gibt es noch keine Bibliothek, der Sketch kann noch nichts senden. Verdrahtung und Shield stimmen bereits."
protoNote: Ins rote Prototyping-Steckfeld stecken für sauberen Pin-Zugang und aufrechte Antenne.
howToConnect: VCC→5V, GND→GND und DATA → beliebiger freier Digital-Pin (z. B. D12 oder D8).
summary: Sendet drahtlose 433-MHz-Funkpakete an einen 433-MHz-Empfänger auf einem zweiten Board — funktioniert auch durch Wände ohne Sichtverbindung!
ideas:
  - Drahtlose Türklingel
  - Funk-Außen-Wettersensor
  - Einfache RC-Auto-Fernsteuerung
flowDir: out
flow:
  - MCU (Bibliothek in Arbeit)
  - Digitaler DATA-Pin
  - 433-MHz-SAW-Oszillator
  - 17,3-cm-Drahtantenne
  - 433-MHz-Funkwellen
flowNote: "Digitalausgang (Einweg): DATA an einen freien Digital-Pin; eine 17,3 cm lange Drahtantenne erhöht die Reichweite enorm."
hardwarePitfalls:
  - critical: "In Arbeit: Für dieses Modul gibt es noch keine Bibliothek. Der Sketch richtet nur den DATA-Pin ein und sendet nichts."
  - tip: Einen 17,3 cm langen geraden Draht am ANT-Pad anbringen — ohne Antenne liegt die Reichweite unter 1 Meter!
  - tip: "Einweg-Funk: zusammen mit einem 433-MHz-Empfänger auf einem zweiten K-Comp verwenden."
---

Dieses kompakte FS1000A-Modul ist ein 433,92-MHz-ASK/OOK-Funksender (On-Off-Keying) mit einem präzisen SAW-Resonator. Schaltet das K-Comp den DATA-Pin auf HIGH, sendet der Oszillator ein 433-MHz-Funksignal über die Antenne; bei LOW verstummt der Träger. Eine Bibliothek muss die Daten mit synchronisierten Bit-Mustern und Prüfsumme verpacken, damit ein 433-MHz-Empfänger kurze Nachrichten zuverlässig dekodiert. Diese Bibliothek gibt es im Konfigurator noch nicht.
