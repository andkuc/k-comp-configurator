---
docQuality: reviewed
sourceHash: e1c1d0d4
friendlyName: OLED-Display (SSD1306)
subtitle: 128×64 Monochrom-I²C-Display
maxReason: Zwei SSD1306-Displays können einen I²C-Bus über die Adressen 0x3C und 0x3D teilen.
howToConnect: Verbinde GND, VCC (3,3 V oder 5 V), SCL und SDA mit dem I²C-Bus.
summary: Kontrastreiches, selbstleuchtendes 128×64-Pixel-Monochrom-OLED-Display über den Zweidraht-I²C-Bus.
ideas:
  - Sensor-Dashboard
  - Live-Balkendiagramm
  - Menü-Oberfläche
flowDir: out
flow:
  - MCU-Framebuffer
  - I²C (SDA/SCL)
  - SSD1306-Treiber
  - 128×64 OLED-Pixel
flowNote: "I²C-Bus (Standard 0x3C, optional 0x3D): läuft an 3,3 V oder 5 V und teilt SDA/SCL mit anderen I²C-Modulen."
hardwarePitfalls:
  - warning: Ein voller 128×64-Monochrom-Framebuffer belegt 1024 B SRAM (auf ESP32-S3 problemlos; auf ATmega328P SRAM-Budget beachten).
  - warning: Vor dem Einschalten die aufgedruckte GND/VCC-Reihenfolge (GND-VCC-SCL-SDA vs. VCC-GND-SCL-SDA) am Modul prüfen — es gibt zwei verbreitete Pinbelegungen.
---

Ein OLED-Panel besteht aus 128×64 winzigen organischen Leuchtdioden, gesteuert vom SSD1306-Controller. Da jedes aktive Pixel selbst leuchtet (keine Hintergrundbeleuchtung), ist der Kontrast gestochen scharf und der Stromverbrauch hängt direkt von der Anzahl heller Pixel ab. Der Mikrocontroller schreibt Bilddaten über den Zweidraht-I²C-Bus.
