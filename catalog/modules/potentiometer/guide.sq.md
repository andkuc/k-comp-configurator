---
docQuality: reviewed
sourceHash: a173a362
friendlyName: Potenciometër Rrotullues
subtitle: Ndarës Tensioni Linear Analog 10 kΩ
maxReason: Deri në 3 potenciometra rrotullues (kufizuar nga kanalet e lira ADC).
howToConnect: Lidhe pinat anësorë në VCC (tensioni logjik i pllakës) dhe GND, ndërsa pinin e mesit (SIG) në një pin analog ADC.
summary: Potenciometër rrotullues linear 10 kΩ që funksionon si ndarës i vazhdueshëm tensioni nga 0 V deri në VCC.
ideas:
  - Rregullues ndriçimi LED
  - Kontrollues këndi servo
  - Rregullues pragu
flowDir: in
flow:
  - Këndi i rrotullimit
  - Ndarësi 10 kΩ
  - Tension analog
  - ADC e MCU
flowNote: Ushqeni VCC gjithmonë me tensionin logjik të pllakës (3.3 V në ESP32-S3, 5 V në AVR).
hardwarePitfalls:
  - warning: Përshtatni VCC me tensionin logjik të MCU (3.3 V në ESP32-S3, 5 V në ATmega328P) që tensioni të mos kalojë kufirin ADC.
  - tip: Në ESP32-S3 preferoni pinat ADC1 (GPIO1–GPIO10) që matjet të funksionojnë edhe kur Wi-Fi është aktiv.
  - tip: Përdorni një filtër mesatarizues nëse vlerat ADC luhaten lehtë.
---

Potenciometri rrotullues është një ndarës i ndryshueshëm tensioni 10 kΩ ndërmjet VCC dhe GND që jep tension analog 0 V deri në VCC për hyrjen ADC.
