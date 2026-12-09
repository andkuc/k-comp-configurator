---
docQuality: reviewed
sourceHash: e1c1d0d4
friendlyName: Ekran OLED (SSD1306)
subtitle: Ekran Monokrom I²C 128×64
maxReason: Dy ekrane SSD1306 mund të ndajnë një bus I²C përmes adresave 0x3C dhe 0x3D.
howToConnect: Lidhe GND, VCC (3.3 V ose 5 V), SCL dhe SDA në busin I²C.
summary: Ekran OLED monokrom 128×64 pikselë me kontrast të lartë dhe komunikim me 2 tela I²C.
ideas:
  - Panel sensorësh
  - Grafik me shtylla në kohë reale
  - Ndërfaqe me menu
flowDir: out
flow:
  - Buferi MCU
  - I²C (SDA/SCL)
  - Kontrolluesi SSD1306
  - Pikselët OLED 128×64
flowNote: "Busi I²C (0x3C ose 0x3D): punon me 3.3 V ose 5 V dhe ndan SDA/SCL me module të tjera."
hardwarePitfalls:
  - warning: Një bufer i plotë 128×64 zë 1024 B SRAM (pa problem në ESP32-S3; kontrolloni buxhetin SRAM në ATmega328P).
  - warning: Kontrolloni renditjen e shtypur GND/VCC (GND-VCC-SCL-SDA kundrejt VCC-GND-SCL-SDA) para ushqimit — ekzistojnë dy variante të zakonshme.
---

Paneli OLED përbëhet nga 128×64 dioda organike të kontrolluara nga çipi SSD1306. Çdo piksel ndriçon vetë pa dritë prapavije, duke dhënë kontrast të lartë dhe komunikim të thjeshtë përmes busit I²C.
