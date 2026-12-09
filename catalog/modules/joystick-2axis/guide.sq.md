---
docQuality: reviewed
sourceHash: c1bc3d4a
friendlyName: Joystick 2-Boshtesh
subtitle: Dy Potenciometra Analogë + Buton Shtypjeje
maxReason: Çdo joystick përdor 2 kanale analoge ADC (VRX + VRY) plus një pin opsional dixhital.
howToConnect: Lidhe GND, VCC (tensioni i pllakës), VRX dhe VRY në dy pina ADC dhe opsionalisht SW në një pin dixhital.
summary: Joystick analog me 2 boshte dhe rikthim me sustë (dy potenciometra 10 kΩ) me buton opsional në qendër.
ideas:
  - Telekomandë roboti
  - Kontroll servo Pan/Tilt
  - Navigim në menu OLED
flowDir: in
flow:
  - Lëvizja X/Y
  - 2× Potenciometra
  - 2× ADC analog
  - MCU
flowNote: Përdor 2 kanale ADC (VRX, VRY) + pin opsional SW; përshtatni VCC me tensionin e pllakës.
hardwarePitfalls:
  - warning: Ushqeni VCC me tensionin logjik të pllakës (3.3 V në ESP32-S3, 5 V në ATmega328P) dhe shtoni një zonë të vdekur në qendër.
  - tip: Vlera qendrore në qetësi luhatet lehtë (~512 në 10-bit, ~2048 në 12-bit) — aplikoni gjithmonë zonë të vdekur ±5%.
  - tip: Shtoni një zonë të vdekur ±5% në qendër për të shmangur lëvizjen e padëshiruar.
---

Joystick-u me 2 boshte kombinon dy potenciometra 10 kΩ (VRX dhe VRY) me rikthim me sustë dhe një buton shtypjeje (SW).
