---
docQuality: reviewed
sourceHash: 91f84000
friendlyName: GPS-Standortempfänger
subtitle: u-blox 6M NMEA Satelliten-GPS
maxReason: Nutzt SoftwareSerial (UART) — der ATmega328P kann immer nur einen SoftwareSerial-Port gleichzeitig abhören.
howToConnect: "VCC→5V und GND→GND verbinden. Datenleitungen ÜBERKREUZEN: Modul TX → K-Comp RX-Pin und Modul RX → K-Comp TX-Pin (z. B. D6/D7)."
summary: Das NEO-6M GPS-Modul ist ein GPS-Empfänger, der Funksignale von Satelliten in der Erdumlaufbahn empfängt. Es liefert dir exakte Position (Breiten-/Längengrad), Höhe, Geschwindigkeit und Uhrzeit.
ideas:
  - Fahrrad-Tacho & Streckenmesser
  - Schatzsuche- / Geocaching-Kompass
  - Hochpräzise Satelliten-Digitaluhr
flowDir: in
flow:
  - Satelliten
  - Keramikantenne
  - GPS-Chip (NEO-6M)
  - Serielle Daten (NMEA)
  - MCU
flowNote: Satelliten-Zeitstempel werden im NEO-6M ausgewertet und laufend als NMEA-Datensätze mit 9600 Baud übertragen.
hardwarePitfalls:
  - warning: Ein Kaltstart dauert 1 bis 5 Minuten und benötigt freie Sicht zum Himmel (Keramikantenne ans Fenster oder ins Freie legen).
  - warning: "UART-Leitungen über Kreuz verbinden: GPS TX an MCU RX (z. B. D6) und GPS RX an MCU TX (z. B. D7)."
---

Das Modul enthält eine kleine Keramikantenne und einen hochempfindlichen Funkempfänger.

- **Triangulation:** Es empfängt Zeitstempel von Satelliten. Aus der Signallaufzeit (Time of Flight) von mindestens 3 Satelliten berechnet der Chip deine Position.
- **Kommunikation:** Die Daten werden per **serieller Schnittstelle (UART)** an den Mikrocontroller geschickt. Das Modul „spricht“ das Protokoll **NMEA**, das diese Bibliothek in Zahlen übersetzt.
