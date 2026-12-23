---
docQuality: reviewed
sourceHash: 44835889
friendlyName: Fingerabdruck-Scanner
subtitle: Optischer biometrischer Fingerabdruck-Sensor
maxReason: Nutzt SoftwareSerial (UART — nur ein aktiver Empfänger gleichzeitig).
howToConnect: "V+→3,3V (niemals 5V) und GND→GND verbinden, dann TX → K-Comp RX und RX → K-Comp TX kreuzen. Auch der RX-Pin des Sensors verträgt nur 3,3V: An einem 5V-Board wie dem K-Comp V2 einen Spannungsteiler (z. B. 1,5kΩ / 3kΩ) in diese Leitung setzen oder den 3,3V-Wireless-Slot nutzen."
summary: Der AS608 ist ein biometrischer optischer Scanner. Er besitzt einen internen Digitalen Signalprozessor (DSP), der einen Fingerabdruck analysiert, dessen Geometrie in ein mathematisches 512-Byte-Modell umwandelt und im eigenen Onboard-Flash-Speicher ablegt.
ideas:
  - Biometrische Schatzkiste oder Spindschloss
  - Geheimer PC-Login-Entsperrer (mit CH9329)
  - Mehrbenutzer-Zutrittsalarm
flowDir: in
flow:
  - LED-Blitz
  - Bildaufnahme
  - DSP-Analyse
  - UART-Pakete
  - MCU
flowNote: Der integrierte DSP wandelt den Fingerabdruck in ein 512-Byte-Template im Sensor-Flash um.
hardwarePitfalls:
  - critical: Der AS608-Chip arbeitet strikt mit 3,3V; ein Anschluss von VCC oder UART an 5V zerstört den Sensor sofort.
  - critical: "Die serielle Leitung muss gekreuzt werden: MCU-RX an Sensor-TX und MCU-TX an Sensor-RX am 3,3V-Erweiterungsport."
  - warning: Während LED-Beleuchtung und DSP-Abgleich zieht das Modul bis zu ~120 mA Spitzenstrom.
---

Das Modul kommuniziert über eine serielle Schnittstelle (UART). Auf Befehl beleuchtet eine helle LED das Glasprisma. Der interne Prozessor nimmt das Bild auf, vermisst die Minuzien (Linienenden und Verzweigungen) und vergleicht sie mit seiner internen Datenbank.

- **Stromversorgung:** Der Silizium-Chip arbeitet strikt mit **3,3V** – wenn du `VCC` an `5V` anschließt, wird der Chip sofort zerstört.
- **Stromaufnahme:** Wenn die LED aufleuchtet und der interne Prozessor rechnet, zieht der Sensor bis zu `~120 mA`.
