---
docQuality: reviewed
sourceHash: 9de895c4
friendlyName: Sensor i Shtypjes & Temperaturës
subtitle: Temperaturë & Shtypje Barometrike
maxReason: Hardueri mbështet deri në 2 module përmes adresave I²C 0x76 (SDO=GND) dhe 0x77 (SDO=VCC).
howToConnect: Lidhe 4 pinat aktivë (VCC, GND, SCL, SDA) me cilindo header I²C të K-Comp (H1, H2 ose H3). Lëri pa lidhur pinat e hirtë CSB dhe SDO.
summary: BMP280 është një sensor dixhital me saktësi të lartë për matjen e Presionit Barometrik dhe Temperaturës. Meqë presioni i ajrit ndryshon me lartësinë, ky sensor përdoret shpesh për të llogaritur Lartësinë (mbi nivelin e detit).
ideas:
  - Stacion meteorologjik i klasës
  - Matës i katit të ashensorit / lartësisë
  - Alarm i rënies së shtypjes para stuhisë
flowDir: in
flow:
  - Ajri i Ambientit
  - Diafragma BMP280
  - ADC
  - Të dhëna I2C
  - MCU
flowNote: Vlerat e kalibrimit nga fabrika kompensojnë temperaturën dhe presionin në mënyrë dixhitale.
hardwarePitfalls:
  - warning: Adresa parazgjedhur I2C është 0x76 (SDO LOW); modulet me SDO HIGH përdorin 0x77.
  - tip: Nëse presioni ndryshon me 1 hPa nga moti, lartësia e llogaritur zhvendoset me ~8.5 m.
  - critical: BMP280 raporton ID 0x58, ndërsa BME280 me pamje të ngjashme raporton 0x60.
---

Brenda çipit ndodhet një diafragmë e vogël „piezorezistive“ që përkulet lehtë nën peshën e atmosferës.

- **Presioni:** Mat **Presionin Absolut** të ajrit përreth në Paskal (`Pa`).
- **Temperatura:** Përfshin një sensor temperature për të kompensuar leximet e presionit (ajri i ftohtë është më i dendur se ajri i ngrohtë).
- **Saktësia Dixhitale:** Ashtu si **AHT10**, përpunon të dhënat brenda dhe dërgon sinjal dixhital, i pandjeshëm ndaj zhurmave elektrike.
