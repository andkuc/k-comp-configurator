---
docQuality: reviewed
sourceHash: 4be20604
friendlyName: Sensor i Pluhurit të Imët (PM)
subtitle: Sensor Lazer PM1.0 / PM2.5 / PM4 / PM10
maxReason: Adresë fikse I²C 0x69 dhe tërheq ~60mA për ventilatorin e lazerit.
shortWarn: Adresë I²C 0x69 (lidhe SAO→GND te BMI160 nëse i përdor të dy).
howToConnect: Lidhe VCC (pini 1), SDA (pini 2), SCL (pini 3) dhe GND (pini 5) me cilindo header I²C të K-Comp (H1–H3) dhe lidhe edhe SEL (pini 4) me GND. Nëse SEL mbetet i palidhur, sensori niset në modalitetin UART dhe nuk shfaqet në busin I²C.
summary: SPS-30 është një numërues optik grimcash i nivelit shkencor. Ai vepron si një monitor i cilësisë së ajrit, duke thithur ajrin e ambientit për të matur grimcat mikroskopike të pluhurit, tymit dhe polenit që pluskojnë rreth nesh.
ideas:
  - Semafor i cilësisë së ajrit në klasë
  - Detektor tymi nga printeri 3D / saldimi
  - Regjistrues portativ i pluhurit
flowDir: in
flow:
  - Ajri
  - Ventilatori i Brendshëm
  - Rrezja Lazer
  - Fotodioda
  - Të dhëna I2C
  - MCU
flowNote: Shpërndarja e dritës lazer numëron dhe mat grimcat në ajër me ~1 Hz përmes I2C.
hardwarePitfalls:
  - critical: Pini 4 (SEL) në lidhësin e SPS30 DUHET të lidhet me GND për I2C; i palidhur zgjedh modalitetin UART.
  - warning: Kërkon furnizim të qëndrueshëm 5V (~60 mA vazhdimisht, ~80 mA në nisje të ventilatorit); 3.3V nuk mjafton.
  - tip: Në modalitetin 16-bitësh, dendësia ekstreme e grimcave (p.sh. tym qiriu) ngop leximet në 65535.
---

Një ventilator brenda sensorit thith ajrin përmes një dhome matëse. Ndërsa ajri kalon, një **rreze lazer** ndriçon grimcat.

- **Shpërndarja e Lazerit:** Kur një grimcë kalon përmes lazerit, një fotodiodë kap këtë dritë. Duke matur shkëlqimin, sensori e di sa e madhe ishte grimca!
- **Kategorizimi:** I rendit grimcat sipas madhësisë: `PM1.0` (tym shumë i imët), `PM2.5` (pluhur i imët/tyme shkarkimi), `PM4.0` dhe `PM10.0` (polen i madh/pluhur i trashë).
