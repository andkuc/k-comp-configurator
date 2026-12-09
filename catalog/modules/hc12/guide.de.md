---
docQuality: reviewed
sourceHash: 31133cf6
friendlyName: Langstrecken-Funkmodul
subtitle: 433-MHz Langstrecken-UART-Transceiver
maxReason: Nutzt SoftwareSerial (UART); ein Funkmodul pro K-Comp-Board.
howToConnect: VCC→5V, GND→GND verbinden und TXD → K-Comp RX sowie RXD → K-Comp TX kreuzen. SET für normalen Betrieb frei lassen.
summary: Wie ein Walkie-Talkie für Textdaten — ermöglicht zwei K-Comp-Boards drahtlosen Datenaustausch quer durchs Klassenzimmer oder den Schulhof (hunderte Meter)!
ideas:
  - Zwei-Board-Funkchat (mit CardKB)
  - Funk-Wetterstation + Innenanzeige
  - Drahtloses Multiplayer-Tic-Tac-Toe
flowDir: bi
flow:
  - K-Comp A
  - UART (9600 gekreuzt)
  - HC-12 + 433-MHz-Antenne
  - Funkwellen
  - HC-12 → K-Comp B
flowNote: "UART seriell (bidirektional): zum Testen sind 2 K-Comp-Boards nötig; TXD → K-Comp RX und RXD → K-Comp TX kreuzen."
hardwarePitfalls:
  - tip: Vor dem Senden sicherstellen, dass die Kupfer-Spirale (Antenne) angelötet ist.
  - tip: Wenn mehrere Gruppen im selben Raum testen, per AT-Befehl verschiedene Funkkanäle wählen!
  - tip: Im Serial Monitor Zeilenende (NL / CR+LF) aktivieren, damit zeilenbasierte Empfangsfunktionen das Nachrichtenende erkennen.
---

Zwei HC-12-Module funktionieren wie Walkie-Talkies für digitalen Text. Sendet das K-Comp Zeichen als elektrische 1/0-Pulse mit 9600 Baud über TX, moduliert der Funkchip diese Daten auf eine 433-MHz-Funkwelle und strahlt sie über die Kupfer-Federantenne ab. Auf der Gegenseite fängt ein zweites HC-12-Modul die Wellen auf, demoduliert sie zurück in saubere serielle Impulse und reicht sie über den RX-Pin ans zweite K-Comp weiter.
