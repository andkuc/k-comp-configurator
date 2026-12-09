---
docQuality: reviewed
sourceHash: ae9c5f58
friendlyName: Sensor i Lagështisë & Temperaturës
subtitle: Temperaturë & Lagështi Relative
maxReason: Adresë fikse I²C 0x38 — vetëm një për bus I²C si parazgjedhje.
howToConnect: Lidhe VIN, GND, SCL dhe SDA me cilindo header të lirë I²C (H1–H3) në K-Comp.
summary: "AHT10 është një sensor dixhital me saktësi të lartë që mat dy faktorë mjedisorë: Temperaturën e Ambientit (nxehtësinë) dhe Lagështinë Relative (lagështinë në ajër). Ai është më i saktë dhe më i besueshëm se sensorët e vjetër analogë, sepse i përpunon të dhënat brenda vetes përpara se t'ia dërgojë mikrokontrolluesit."
ideas:
  - Monitor inteligjent i komoditetit të ajrit
  - Kontrollues lagështie për serrë
  - Testues i lagështisë së frymëmarrjes
flowDir: in
flow:
  - Ajri i Ambientit
  - Sensori AHT10
  - ADC
  - Të dhëna I2C
  - MCU
flowNote: Konvertimi i brendshëm 20-bitësh jep lexime dixhitale të kalibruara përmes I2C.
hardwarePitfalls:
  - warning: AHT10 kërkon të paktën 75 ms për çdo matje të brendshme (drejtuesi pret 80 ms për lexim).
  - warning: Leximi i pandërprerë pa pauza ngroh çipin; matni vetëm një herë çdo 2 deri 5 sekonda.
  - tip: Adresa parazgjedhur I2C është 0x38 (AHT10_ADDR_DEFAULT); adresa alternative 0x39 është e disponueshme me AHT10_ADDR_ALT.
---

Sensori përdor një element të posaçëm kapacitiv për të zbuluar lagështinë dhe një gjysmëpërçues për të matur nxehtësinë.

- **Lagështia Relative (RH):** Mat sa avull uji gjendet në ajër krahasuar me sasinë maksimale që ajri mund të mbajë në atë temperaturë (`0%` deri `100%`).
- **Saktësia Dixhitale:** *AHT10* i konverton matjet brenda në vlera dixhitale 20-bitëshe të paketuara në një kornizë 6-bajtëshe I²C. Kështu, leximi mbetet i saktë edhe nëse telat janë të gjatë ose pranë elektronikës tjetër.
