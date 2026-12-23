---
docQuality: reviewed
sourceHash: 64ac9b7b
friendlyName: Taster
subtitle: Kurzhub-Taster (INPUT_PULLUP)
maxReason: Bis zu 4 externe Taster über interne Pull-Up-Widerstände.
howToConnect: Verbinde SIG mit einem Digital-Pin (als INPUT_PULLUP konfiguriert) und GND mit Masse. Nimm dafür zwei Beine auf derselben Seite, denn gegenüberliegende Beine sind im Taster immer verbunden.
summary: Taktiler Taster, der beim Drücken gegen GND schließt und den internen Pull-Up-Widerstand des MCU nutzt.
ideas:
  - Modus-Umschalter
  - Reaktionsspiel
  - Not-Aus-Taster
flowDir: in
flow:
  - Tastendruck
  - Kontakt gegen GND
  - Interner Pull-Up
  - GPIO-Eingang
flowNote: "Active-LOW mit INPUT_PULLUP: gedrückt == LOW. Mechanische Kontakte stets ca. 20 ms entprellen."
hardwarePitfalls:
  - warning: "Gegen GND mit INPUT_PULLUP geschaltet: gedrückt liest LOW, ungedrückt HIGH — ca. 20 ms im Code entprellen."
  - tip: Mechanische Kontakte prellen 5–20 ms — mit dem Entprell-Strukturmuster für saubere Flankenerkennung kombinieren.
  - tip: Nutze das nicht-blockierende Entprell-Strukturmuster, damit die Tasterabfrage loop() nie blockiert.
---

Ein Taster verbindet beim Drücken zwei Metallkontakte. Schließt man ihn zwischen GPIO-Pin und GND an und aktiviert den internen Pull-Up-Widerstand (INPUT_PULLUP), verhindert man offene Eingänge: ungedrückt liegt HIGH an, gedrückt sauber LOW.
