---
docQuality: reviewed
sourceHash: 6f7934b4
friendlyName: Dhënës Radio 433 MHz
subtitle: Dhënës RF ASK 433 MHz (FS1000A)
maxReason: RadioHead RH_ASK përdor Timer1 me një instancë dhënësi për pllakë.
shortWarn: Shto një tel 17.3 cm në pad-in ANT për rreze > 1 m.
protoNote: Vendose në fushën e kuqe Prototyping Area për qasje të pastër dhe antenë vertikale.
howToConnect: Lidhe VCC→5V, GND→GND dhe DATA → cilido pin dixhital i lirë (p.sh. D12 ose D8).
summary: Transmeton paketa të thjeshta radio në 433 MHz te një Marrës 433 MHz në pllakë tjetër — punon edhe përmes mureve pa vijë shikimi!
ideas:
  - Zile dere pa tela
  - Dërgues i sensorit të motit në distancë
  - Telekomandë e thjeshtë makine RC
flowDir: out
flow:
  - K-Comp V2 (RH_ASK)
  - Pini dixhital DATA
  - Oshilatori 433 MHz
  - Antenë teli 17.3 cm
  - Valë radio 433 MHz
flowNote: "Dalje dixhitale (njëdrejtimëshe): lidhni DATA te çdo pin dixhital i lirë; shtoni tel 17.3 cm si antenë."
hardwarePitfalls:
  - tip: Ngjit një tel të drejtë 17.3 cm te pad-i ANT — pa antenë rrezja është nën 1 metër!
  - tip: "Vetëm një drejtim: kombinoje me një Marrës 433 MHz në një K-Comp tjetër."
  - tip: Mbani paketat e shkurtra (1–16 bajt); RH_ASK përdor Timer1, ndaj shmangni kombinimin me servo SG90 në të njëjtën pllakë.
---

Ky modul kompakt FS1000A është një transmetues radio 433.92 MHz ASK/OOK (On-Off Keying) me rezonator preciz SAW. Kur K-Comp e çon pinin DATA në HIGH, oshilatori transmeton valën bartëse 433 MHz përmes antenës; kur DATA është LOW, bartësi fiket. Biblioteka RadioHead (RH_ASK) paketon bajtet tuaja me sinkronizim bitash dhe shumë kontrolli që marrësi 433 MHz t’i rikuperojë mesazhet me besueshmëri.
