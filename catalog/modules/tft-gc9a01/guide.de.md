---
docQuality: reviewed
sourceHash: 593a6738
friendlyName: Rundes Farbdisplay (in Arbeit)
subtitle: 1,28" 240×240 RGB IPS-Display, noch nicht nutzbar
maxReason: "In Arbeit: ein rundes Display pro Projekt."
shortWarn: "In Arbeit, bitte noch nicht verdrahten: Das echte Board nutzt SPI, die hier gezeigte I²C-Verdrahtung funktioniert nicht."
howToConnect: Dieses Modul bitte noch nicht verdrahten. Das echte GC9A01-Board nutzt SPI mit 7 Pins (VCC, GND, SCL = Takt, SDA = Daten, DC, CS, RST), und der Konfigurator unterstützt diesen Bus noch nicht.
summary: Ein gestochen scharfes rundes 240×240 Vollfarb-IPS-Display — ideal für Smartwatch-Zifferblätter, Tachometer, Instrumente und animierte Roboteraugen!
ideas:
  - Smartwatch / analoges Zifferblatt
  - Tachometer oder Neigungsanzeige
  - Animiertes Roboterauge
flowDir: out
flow:
  - MCU
  - SPI-Befehle (in Arbeit)
  - TFT-Controller + VRAM
  - 240×240-RGB-Matrix
  - Rundes Farbdisplay
flowNote: Das Display wird über SPI angesteuert (Takt, Daten, DC, CS, RST). Die Unterstützung für diesen Bus ist in Arbeit.
hardwarePitfalls:
  - critical: "In Arbeit: Das echte Board antwortet nicht auf I²C. SCL und SDA an seiner Stiftleiste sind Takt und Daten von SPI."
  - warning: Der GC9A01-Chip arbeitet mit 3,3V-Logik; ein 5V-Board wie das K-Comp V2 braucht Pegelwandler an den Signalleitungen.
  - tip: Ein volles 240×240-Bild belegt 115 KB, ein Board mit 2 KB SRAM kann es nur in kleinen Teilen zeichnen.
---

Dieses runde 1,28-Zoll-Farbdisplay vereint eine 240×240-Pixel-TFT-LCD-Matrix, eine weiße Hintergrundbeleuchtung und einen Display-Controller (GC9A01) mit eigenem Bildspeicher. Der MCU sendet Zeichenbefehle und Bilddaten über den schnellen SPI-Bus; der Controller speichert sie und frischt alle RGB-Subpixel selbstständig auf. I²C wäre für diese Datenmenge viel zu langsam.
