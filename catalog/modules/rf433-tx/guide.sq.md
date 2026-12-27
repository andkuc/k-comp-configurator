---
docQuality: reviewed
sourceHash: 3de6a683
friendlyName: Dhënës Radio 433 MHz (në punim)
subtitle: Dhënës RF ASK 433 MHz (FS1000A), ende pa mbështetje
maxReason: "Në punim: një dhënës për projekt."
shortWarn: "Në punim: për këtë modul nuk ka ende bibliotekë, prandaj skica nuk mund të dërgojë asgjë. Lidhja dhe Shield-i janë tashmë të sakta."
protoNote: Vendose në fushën e kuqe Prototyping Area për qasje të pastër dhe antenë vertikale.
howToConnect: Lidhe VCC→5V, GND→GND dhe DATA → cilido pin dixhital i lirë (p.sh. D12 ose D8).
summary: Transmeton paketa të thjeshta radio në 433 MHz te një Marrës 433 MHz në pllakë tjetër — punon edhe përmes mureve pa vijë shikimi!
ideas:
  - Zile dere pa tela
  - Dërgues i sensorit të motit në distancë
  - Telekomandë e thjeshtë makine RC
flowDir: out
flow:
  - MCU (biblioteka në punim)
  - Pini dixhital DATA
  - Oshilatori 433 MHz
  - Antenë teli 17.3 cm
  - Valë radio 433 MHz
flowNote: "Dalje dixhitale (njëdrejtimëshe): lidhni DATA te çdo pin dixhital i lirë; shtoni tel 17.3 cm si antenë."
hardwarePitfalls:
  - critical: "Në punim: për këtë modul nuk ka ende bibliotekë. Skica përgatit vetëm pinin DATA dhe nuk dërgon asgjë."
  - tip: Ngjit një tel të drejtë 17.3 cm te pad-i ANT — pa antenë rrezja është nën 1 metër!
  - tip: "Vetëm një drejtim: kombinoje me një Marrës 433 MHz në një K-Comp tjetër."
---

Ky modul kompakt FS1000A është një transmetues radio 433.92 MHz ASK/OOK (On-Off Keying) me rezonator preciz SAW. Kur K-Comp e çon pinin DATA në HIGH, oshilatori transmeton valën bartëse 433 MHz përmes antenës; kur DATA është LOW, bartësi fiket. Një bibliotekë duhet t’i paketojë bajtet me sinkronizim bitash dhe shumë kontrolli që marrësi 433 MHz t’i rikuperojë mesazhet me besueshmëri. Kjo bibliotekë nuk ekziston ende në konfigurues.
