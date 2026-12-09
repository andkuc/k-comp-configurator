---
docQuality: reviewed
sourceHash: 0df21639
friendlyName: Sensor i Dritës (Lux)
subtitle: Intensiteti i Dritës së Ambientit (Lux)
maxReason: Hardueri mbështet deri në 2 module përmes adresave I²C 0x23 (ADDR=GND) dhe 0x5C (ADDR=VCC).
howToConnect: Lidhe VCC, GND, SCL dhe SDA me cilindo header I²C të K-Comp (H1–H3). Lëre ADDR pa lidhur.
summary: GY-302 (me çipin BH1750) është një sensor dixhital i dritës së ambientit që mat intensitetin e dritës në Lux. Ai mbështet ndërrimin e rezolucionit, duke ju lejuar të zgjidhni midis matjes standarde, skanimit me saktësi të lartë për vende të errëta ose leximeve të shpejta me rezolucion më të ulët.
ideas:
  - Dritë nate automatike
  - Demo e ndriçimit automatik të ekranit
  - Alarm me rreze lazer
flowDir: in
flow:
  - Drita e Ambientit
  - Sensori BH1750
  - Të dhëna I2C
  - MCU
flowNote: Një fotodiodë e integruar dhe ADC 16-bitësh e kthejnë dritën e ambientit drejtpërdrejt në Lux.
hardwarePitfalls:
  - warning: Adresa parazgjedhur I2C është 0x23 (ADDR LOW/i palidhur); lidhja e ADDR në HIGH e ndryshon në 0x5C.
  - tip: GY302_MODE_HIGH rrit rezolucionin në 0.5 lx për vende të errëta, por përgjysmon kufirin maksimal (~27,306 lx).
---

Imagjinoni GY-302 si një panel diellor mikroskopik të kombinuar me një kovë dhe një kronometër.

- **Fotodioda (Kapja e Dritës):** Brenda çipit ndodhet një gjysmëpërçues i quajtur fotodiodë. Kur fotonet godasin diodën, ajo e shndërron energjinë e dritës në një rrymë të vogël elektrike. Sa më e ndritshme dhoma, aq më e fortë rryma.
- **ADC (Numërimi i Dritës):** Sensori përdor një konvertues analog-dixhital (ADC) të brendshëm për të mbledhur këtë rrymë për një kohë të caktuar dhe e kthen në një numër të papërpunuar 16-bitësh.
- **Matematika (Konvertimi në Lux):** Për ta kthyer këtë numër në vlerë reale Lux, faktori standard i konvertimit kërkon ta pjesëtojmë numrin me `1.2` (dhe me `2` në `GY302_MODE_HIGH`).
