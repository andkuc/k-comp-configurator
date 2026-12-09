---
docQuality: reviewed
sourceHash: d3b5c0c7
friendlyName: Rundes Farbdisplay (1.28")
subtitle: 240×240 RGB IPS-Display (I²C)
maxReason: Einzelne I²C-Display-Adresse (0x3D) und ca. 220 B SRAM-Bedarf.
shortWarn: Über I²C (H1–H3) verbinden. Bei Kombination mit OLED den OLED-Paged-Modus nutzen.
howToConnect: Die 4 aktiven I²C-Pins (VCC, GND, SCL, SDA) an einen beliebigen K-Comp I²C-Header (H1–H3) anschließen. Die ausgegrauten Pins DC, CS und RST bleiben frei.
summary: Ein gestochen scharfes rundes 240×240 Vollfarb-IPS-Display — ideal für Smartwatch-Zifferblätter, Tachometer, Instrumente und animierte Roboteraugen!
ideas:
  - Smartwatch / analoges Zifferblatt
  - Tachometer oder Neigungsanzeige
  - Animiertes Roboterauge
flowDir: out
flow:
  - K-Comp V2
  - I²C-Befehle (0x3D)
  - TFT-Controller + VRAM
  - 240×240-RGB-Matrix
  - Rundes Farbdisplay
flowNote: "I²C-Bus (0x3D): VCC, GND, SCL und SDA an H1–H3 anschließen; die ausgegrauten Pins bleiben frei."
hardwarePitfalls:
  - tip: "Bei gleichzeitiger Nutzung von Onboard-OLED und rundem TFT: OLED auf Paged-Modus stellen (spart 894 B SRAM)."
  - warning: I²C-Adresse ist 0x3D (kollidiert nicht mit dem Onboard-OLED auf 0x3C).
  - tip: Für flüssige, flackerfreie Anzeigen nur die geänderten Bereiche neu zeichnen statt bei jedem Durchlauf den gesamten Bildschirm zu löschen.
---

Dieses runde 1,28-Zoll-Farbdisplay besitzt eine 240×240-Pixel-TFT-LCD-Matrix mit weißer Hintergrundbeleuchtung und eigenem Grafikspeicher im Display-Controller. Statt 115 KB Bilddaten im knappen 2-KB-SRAM des K-Comp zu halten, sendet das K-Comp kompakte Zeichenbefehle (Linien, Kreise, Text, Zeiger) über den Zweidraht-I²C-Bus (SDA/SCL, Adresse 0x3D). Der Display-Controller aktualisiert seinen internen Bildspeicher und steuert alle RGB-Pixel selbstständig an.
