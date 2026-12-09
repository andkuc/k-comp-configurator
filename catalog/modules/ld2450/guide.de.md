---
docQuality: reviewed
sourceHash: 45fc6bda
friendlyName: Mehrpersonen-Bewegungsradar
subtitle: 24-GHz Multi-Target XY-Tracking-Radar
maxReason: Nutzt SoftwareSerial (UART — ein aktiver SoftwareSerial-Empfänger am ATmega328P).
shortWarn: Radar-Baudrate für AVR-SoftwareSerial auf ≤19200 reduzieren.
howToConnect: 5V→5V, GND→GND sowie TX → K-Comp RX und RX → K-Comp TX am 4-Pin-Header kreuzen.
summary: Verfolgt Live-X/Y-Position und Geschwindigkeit von bis zu 3 bewegten Personen gleichzeitig per 24-GHz-Radar — perfekt für ein Live-Radarbild am OLED!
ideas:
  - Live-Sci-Fi-Radarbildschirm am OLED
  - Zonen-Raumalarm
  - Automatischer Servo-Scheinwerfer, der dir folgt
flowDir: in
flow:
  - Bis zu 3 Personen
  - 24-GHz-Antennenarray
  - X/Y-Radar-DSP
  - UART (gekreuzt)
  - K-Comp V2
flowNote: "UART seriell: TX ↔ RX über Kreuz verbinden; Baudrate für stabilen ATmega328P-Empfang auf ≤19200 senken."
hardwarePitfalls:
  - warning: Wie beim LD2410C die Baudrate für AVR-SoftwareSerial auf ≤19200 reduzieren.
  - tip: Erkennt bewegte Personen am besten in einem 6-Meter-Kegel.
  - tip: Modul aufrecht in Richtung Raum montieren und keine Metallteile direkt vor den goldenen Patch-Antennen platzieren.
---

Der HLK-LD2450 ist ein 24-GHz-Mehrpersonen-Radar mit mehreren Empfangsantennen. Durch Auswerten von Signallaufzeit (Entfernung) und feinsten Phasenunterschieden zwischen den Antennen (Einfallswinkel) berechnet sein interner Prozessor gleichzeitig die 2D-X/Y-Koordinaten und Geschwindigkeit von bis zu drei sich bewegenden Personen im 6-Meter-Bereich. Die fertigen Zielkoordinaten werden laufend als kompakte Datenpakete über serielles UART gesendet.
