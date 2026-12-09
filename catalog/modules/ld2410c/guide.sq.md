---
docQuality: reviewed
sourceHash: 400807b3
friendlyName: Radar i Pranisë Njerëzore
subtitle: Detektor Pranie 24GHz mmWave
maxReason: Përdor SoftwareSerial UART (një marrës SoftwareSerial në ATmega328P).
shortWarn: Ul shpejtësinë baud të radarit në ≤19200 për AVR SoftwareSerial.
howToConnect: Lidhe VCC→5V, GND→GND dhe kryqëzo TX → RX i K-Comp dhe RX → TX i K-Comp.
summary: LD2410C është një sensor „mmWave Radar“. Ndryshe nga sensorët e thjeshtë të lëvizjes (PIR) që shohin vetëm lëvizjen, ky radar dërgon valë radio me frekuencë të lartë për të zbuluar Praninë. Përmban një transmetues dhe marrës radio 24 GHz. Mund të zbulojë njerëz të palëvizshëm duke ndjerë lëvizjet e vogla gjatë frymëmarrjes.
ideas:
  - Llambë tavoline që qëndron ndezur ndërsa rri ulur
  - Numërues i pranisë në dhomë
  - Ekran që zgjohet pa prekje
flowDir: in
flow:
  - Valët e Radarit
  - Reflektimi
  - Çipi LD2410C
  - UART Serial
  - MCU
flowNote: Reflektimet FMCW 24 GHz dekodohen në modul dhe transmetohen vazhdimisht si korniza binare UART.
hardwarePitfalls:
  - critical: Shpejtësia nga fabrika është 256000 baud (tepër shpejt për AVR SoftwareSerial); kaloni në 9600 baud për AVR ose riktheni 256000 për aplikacionin Bluetooth.
  - warning: Radari 24 GHz depërton plastikë dhe dru të hollë, por bllokohet nga metali; siguroni furnizim të qëndrueshëm 5V (~80 mA).
---

- **Teknologjia:** Përdor teknologjinë e radarit „FMCW“ (Frequency Modulated Continuous Wave), si në makinat moderne.
- **Këndi i Rrezes:** Sheh një kon prej rreth `60°`. Nuk sheh dot përmes metalit, por **sheh përmes plastikës dhe drurit të hollë** (ndaj mund ta fshihni brenda një kutie të printuar në 3D!).
- **Energjia:** Kërkon `5V` dhe konsumon rreth `80 mA`.
