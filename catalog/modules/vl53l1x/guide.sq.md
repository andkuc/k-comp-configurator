---
docQuality: reviewed
sourceHash: b6ded355
friendlyName: Sensor Lazer i Distancës
subtitle: Distancë Lazer Time-of-Flight (400 cm)
maxReason: Adresë standarde I²C 0x29 (përplaset me TCS34725 nëse bashkohen).
howToConnect: Lidhe VIN, GND, SDA dhe SCL me cilindo header I²C të K-Comp (H1–H3). Lëri INT dhe SHUT pa lidhur.
summary: TOF400C është një modul matjeje për distanca të gjata i ndërtuar rreth çipit VL53L1X. Ai funksionon si një sistem LIDAR (Light Detection and Ranging), duke matur distanca deri në 400 cm me rezolucion mm.
ideas:
  - Metër lazer në OLED
  - Numërues njerëzish në hyrje
  - Shmangie pengesash për robot
flowDir: in
flow:
  - Lazer Infra i Kuq
  - Objekti i Synuar
  - Marrësi SPAD
  - Të dhëna I2C
  - MCU
flowNote: Koha e vajtje-ardhjes së lazerit 940 nm Klasa 1 (~10 ns në 1.5 m) kthehet në mm me Përzgjedhje Dinamike SPAD.
hardwarePitfalls:
  - critical: Hiqni çdo film mbrojtës ose kapak të zi mbi optikë; nëse lazeri prek plastikën shfaqet interferenca optike („muri 20 cm“).
  - warning: Drita direkte e diellit verbon marrësin SPAD 940 nm (jashtë përdorni TOF400C_MODE_SHORT), dhe objektet nën 40 mm janë në zonën e verbër.
---

Ndryshe nga sensorët me ultratinguj (p.sh. *HC-SR04*) që përdorin zërin, ky është një sensor optik *Time-of-Flight (ToF)*.

- **Lazeri:** Lëshon pulse të shpejta drite lazer infra të kuqe `940 nm`, të padukshme dhe të sigurta për sytë (Klasa 1).
- **Kronometri:** Përdor një matricë shumë të ndjeshme *SPAD (Single Photon Avalanche Diode)* për të zbuluar dritën që kthehet nga objekti. Duke matur nanosekondat e kthimit të dritës, llogarit distancën!
- **Shembull:** Nëse vendosni dorën `1.5 m` larg sensorit, pulsi i lazerit udhëton `3.0 m` gjithsej. Koha e vajtje-ardhjes është rreth `10 ns`.
