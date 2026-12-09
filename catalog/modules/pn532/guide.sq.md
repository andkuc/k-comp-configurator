---
docQuality: reviewed
sourceHash: cdef12eb
friendlyName: Lexues Kartash NFC / RFID
subtitle: Lexues & Shkrues 13.56MHz RFID / NFC
maxReason: Adresë fikse I²C 0x24 (~16 B SRAM me drejtuesin K-Comp v2).
shortWarn: "Çelësi DIP në modul për I²C: SW1=ON, SW2=OFF."
howToConnect: Vendose çelësin e vogël në pllakën e kuqe në modalitetin I²C (SW1 = ON, SW2 = OFF), pastaj lidhe VCC, GND, SDA dhe SCL në cilindo header I²C (H1–H3).
summary: Kontrolluesi PN532 është një lexues dhe shkrues NFC (Near Field Communication). Ai ju lejon të ruani dhe lexoni të dhëna—si tekst, numra ose numra serialë unikë (UID)—në etiketa ose karta plastike.
ideas:
  - Sistem aksesi elektronik për dollap / derë
  - Skaner prezence në klasë
  - Jukebox ose figurina lojërash me NFC
flowDir: bi
flow:
  - Etiketë NFC (Pasive)
  - Fushë Magnetike 13.56 MHz
  - Antena & Çipi PN532
  - Linja I2C (0x24)
  - MCU
flowNote: PN532 furnizon etiketat pasive NFC me fushë 13.56 MHz dhe shkëmben slote 16-bajtëshe përmes I2C.
hardwarePitfalls:
  - critical: Çelësat e vegjël DIP në modulin PN532 DUHET të jenë në modalitetin I2C (Çelësi 1 = ON, Çelësi 2 = OFF); përndryshe MCU nuk e sheh sensorin.
  - critical: Mos shkruani kurrë në Slotin 0 (UID) të MIFARE Classic ose në trailer-at 3, 7, 11, 15, ... — mbishkrimi i çelësave mund ta bllokojë përgjithmonë sektorin.
---

Moduli përmban një procesor dhe një antenë bakri të integruar.

- **Fusha Magnetike:** Kur furnizohet me energji, ai lëshon një fushë magnetike `13.56 MHz`.
- **Energji Pasive:** Etiketat nuk kanë bateri. Kur një etiketë hyn në fushë, ajo mbledh energji nga fusha magnetike, ndez mikroçipin e saj dhe i përgjigjet modulit.
