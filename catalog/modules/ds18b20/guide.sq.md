---
docQuality: reviewed
sourceHash: b3221378
friendlyName: Sondë Temperature e Papërshkueshme nga Uji
subtitle: Sondë Temperature 1-Wire Rezistente ndaj Ujit
maxReason: Deri në 2 sonda punojnë shkëlqyeshëm (p.sh. temperaturë e brendshme vs. e jashtme).
shortWarn: E pajisur paraprakisht me rezistencën 4.7 kΩ pull-up — lidhe direkt me 5V, GND & pin dixhital.
howToConnect: Sonda e laboratorit vjen tashmë me rezistencën 4.7 kΩ pull-up të integruar — nuk duhet rezistencë shtesë në breadboard! Lidhe E kuqe → 5V, E zezë → GND dhe E verdhë (DQ) → cilido pin dixhital i lirë (p.sh. D8).
summary: DS18B20 është një sensor temperature shumë i saktë brenda një sonde të papërshkueshme nga uji. Ai mat temperaturën e lëngjeve, tokës ose mjediseve të vështira nga -55°C deri +125°C.
ideas:
  - Alarm i temperaturës së çajit / çokollatës
  - Termometër akuariumi me alarm
  - Regjistrues me 2 sonda (brenda vs. jashtë)
flowDir: in
flow:
  - Nxehtësia e Ambientit
  - Kapsula e Papërshkueshme
  - Sensori i Silicit
  - ADC & Të dhëna 1-Wire
  - MCU
flowNote: Linja dydrejtimëshe 1-Wire kërkon një rezistor të jashtëm pull-up 4.7 kΩ drejt 5 V.
hardwarePitfalls:
  - critical: DUHET të lidhni një rezistor 4.7 kΩ midis telit të të dhënave dhe 5V, përndryshe sensori nuk komunikon kurrë.
  - warning: Vetëm maja metalike e argjendtë është e papërshkueshme nga uji; tubi i zi tkurrës shkrin në ujë të valë.
---

Ky sensor përdor protokollin *1-Wire*. Ndryshe nga I²C (që kërkon dy linja), 1-Wire komunikon duke përdorur vetëm *një pin dixhital*.

- **Telat:** Sensori ka 3 tela: **E zezë (GND/0V)**, **E kuqe (Furnizim/5V)**, dhe **E verdhë (të dhëna, p.sh. D12)** + rezistor `4.7kΩ` i lidhur me `5V`.

⚠️ **Rezistori Pull-up** Meqë teli i vetëm dërgon të dhëna në të dy drejtimet, i duhet „ndihmë“ për t'u kthyer në „High“. **DUHET të vendosni një rezistor `4.7kΩ` midis telit të të dhënave dhe `5V`.** Nëse e harroni, sensori nuk komunikon kurrë!
