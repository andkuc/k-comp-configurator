---
docQuality: reviewed
sourceHash: 9b436774
friendlyName: WLAN-Modul
subtitle: Onboard-Slot 2,4-GHz WLAN-Modul
maxReason: Steckt direkt im einzelnen 2×4 Onboard-Funk-Slot (nicht gleichzeitig mit HC-05).
shortWarn: Nutzt Onboard-Funk-Slot (S1-7 & S1-8 EIN → reserviert D6/D7).
howToConnect: Direkt in die 2×4-Buchse ESP8266 auf der K-Comp-Platine stecken (3,3V wird automatisch geregelt). DIP-Schalter S1-7 und S1-8 auf EIN lassen.
summary: Das ESP8266 (ESP-01) ist ein winziger, günstiger WLAN-Koprozessor, der deinen Mikrocontroller mit einem 2,4-GHz-Funknetz und dem Internet verbindet. Statt TCP/IP selbst zu programmieren, spricht deine MCU über eine einfache serielle Schnittstelle mit dem ESP8266 und lässt ihn Webseiten abrufen, APIs anfragen oder Messwerte in die Cloud senden.
ideas:
  - WLAN-Temperatur-Webseite fürs Labor
  - IoT-Benachrichtigungs-Taster
  - Browser-gesteuerter Servo oder LED
flowDir: bi
flow:
  - WLAN-Router & Internet
  - 2,4-GHz-Funk
  - ESP8266 (AT-Firmware)
  - UART (9600 Baud)
  - MCU
flowNote: Textbasierte AT-Befehle über UART verbinden sich mit dem 2,4-GHz-WLAN und tauschen TCP/HTTP/HTTPS-Daten aus.
hardwarePitfalls:
  - critical: Der ESP8266 ist strikt ein 3,3-V-Chip (5 V an VCC zerstört ihn) und zieht 250–300 mA Stromspitzen beim Senden.
  - critical: Werksneue ESP-01-Module laufen mit 115200 Baud — zu schnell für AVR-SoftwareSerial-RX; zuerst dauerhaft auf 9600 Baud umstellen.
  - warning: Unterstützt nur 2,4-GHz-WLAN (kein 5 GHz). Auf K-Comp V2 müssen DIP S1-7 und S1-8 auf ON stehen (D7 = RX, D6 = TX).
---

Das ESP-01-Modul wird ab Werk mit **AT-Befehls-Firmware** (ähnlich einem klassischen Modem) ausgeliefert.

- **AT-Befehle:** Deine **MCU** sendet kurze Textkommandos wie `AT+CWJAP` (WLAN verbinden) oder `AT+CIPSTART` (TCP/SSL-Verbindung öffnen) per UART, während der ESP8266 `2,4-GHz`-Funk, Verschlüsselung, DNS und TLS/SSL komplett intern abwickelt.
- **Strikt `3,3V` Versorgung:** Im Gegensatz zu `5V`-Modulen arbeitet der ESP8266 mit `3,3V` und zieht beim Senden kurze Stromspitzen von `250–300 mA`.
- **`9600` Baud für AVR:** Werksmodule nutzen standardmäßig `115200` Baud — zu schnell für den Software-UART-Empfang auf einem ATmega328P. Einmal auf `9600` Baud umgestellt, läuft die Verbindung absolut zuverlässig.
