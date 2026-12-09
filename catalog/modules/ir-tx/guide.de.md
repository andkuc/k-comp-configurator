---
docQuality: reviewed
sourceHash: 69d8c569
friendlyName: Infrarot-Fernbedienungs-Sender
subtitle: 38-kHz Infrarot-Sendediode
maxReason: Nutzt Hardware-Timer2-Trägererzeugung mit einer Sender-Instanz.
howToConnect: VCC→5V, GND→GND und DAT → ein PWM-Pin (~D3 empfohlen).
summary: Der Infrarotsender ist eine spezielle IR-LED (940 nm Wellenlänge), die deinen Mikrocontroller in eine programmierbare Universalfernbedienung verwandelt. Statt sichtbarem Licht sendet sie schnelle, unsichtbare Lichtimpulse an Fernseher, Beamer oder eine zweite MCU mit IR-Empfänger.
ideas:
  - Universal-Beamer-Fernbedienung
  - Infrarot-Lasertag-Sender (mit IR-Empfänger)
  - Geheime IR-Nachrichten zwischen zwei Boards
flowDir: out
flow:
  - MCU
  - Bit-Banging 38/40-kHz-Signal
  - IR-LED (940 nm)
  - Zielgerät (TV / Empfänger)
flowNote: Bit-Banging per micros()/delayMicroseconds() moduliert einen 38- oder 40-kHz-Träger ganz ohne Hardware-Timer-Konflikte.
hardwarePitfalls:
  - tip: 940-nm-Infrarotlicht ist für Menschen unsichtbar; per Smartphone-Kamera lässt sich das violette Blinken der IR-LED prüfen.
  - warning: Immer einen Vorwiderstand (z. B. 100 Ω) oder ein IR-Modul mit Transistorstufe verwenden; direkter GPIO-Betrieb begrenzt die Reichweite auf ~1–2 m.
---

Damit Sonnenlicht und Raumbeleuchtung deinen Fernseher nicht stören, versteckt jedes Fernbedienungsprotokoll seine Bits in einer hochfrequenten Trägerwelle:

- **Modulierter Träger (`38 kHz` / `40 kHz`):** Während eines „Mark“-Pulses schaltet die **MCU** die IR-LED `38.000`-mal pro Sekunde ein und aus (NEC, Samsung, Acer) bzw. `40.000`-mal pro Sekunde (Sony SIRC). Während einer „Space“-Pause bleibt die LED aus.
- **Timer-freies Bit-Banging:** Anders als klassische IR-Bibliotheken, die `Timer2` belegen und PWM oder Buzzer stören, erzeugt dieser Treiber den Träger rein per `micros()` und `delayMicroseconds()`. Du kannst die IR-LED an **jeden beliebigen Digitalausgang** anschließen.
- **Protokoll-Unterschiede:** NEC/Acer starten mit `9 ms`, Samsung mit `4,5 ms`, und Sony sendet `12-Bit`-Frames `3`-mal hintereinander bei `40 kHz`.
