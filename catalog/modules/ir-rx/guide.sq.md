---
docQuality: reviewed
sourceHash: 0d33ea32
friendlyName: Marrës Infra i Kuq (Telekomandë)
subtitle: Demodulator Infra i Kuq 38kHz (NEC)
maxReason: Përdor një interrupt harduerik (D2 ose ~D3) me një dekoder ISR në sfond.
howToConnect: Lidhe VCC→5V, GND→GND dhe OUT strikt në pinin e interrupt-it D2 (INT0) ose ~D3 (INT1).
summary: Telekomanda me 21 butona është një kontrollues klasik pa tel që dërgon komanda përmes dritës së padukshme infrakuqe (IR). Moduli marrës IR vepron si „syri“ i MCU, duke zbuluar këto impulse të shpejta drite dhe duke i përkthyer në komanda dixhitale.
ideas:
  - Robot ose servo me telekomandë
  - Navigim i menusë në OLED pa tela
  - Buzzer kuizi me telekomandë
flowDir: in
flow:
  - Dritë IR (38 kHz)
  - Marrësi IR
  - Ndërprerje Harduerike (D2/D3)
  - MCU
flowNote: Pulset e demoduluara NEC 38 kHz nxisin ndërprerje në skajin rënës, kështu që komandat dekodohen në sfond.
hardwarePitfalls:
  - critical: Ndërprerjet e jashtme harduerike në ATmega328P ekzistojnë VETËM në pinet dixhitale D2 (INT0) dhe D3 (INT1); pinet e tjera nuk dekodojnë.
  - warning: Në K-Comp V2, pini D3 ndahet me butonin Start kur DIP S1-4 është ON — përdorni D2 ose fikni DIP S1-4.
---

Sistemi përdor **Protokollin standard NEC** për komunikim.

- **Vala Bartëse (`38 kHz`):** Që marrësi të mos ngatërrohet nga drita e diellit ose llambat e dhomës, telekomanda pulson LED-in IR jashtëzakonisht shpejt (`38.000` herë në sekondë). Marrësi është i akorduar të „shohë“ vetëm këtë frekuencë.
- **Kodimi me Distancë Pulsesh:** Telekomanda transmeton të dhëna duke pritur. Një pauzë e shkurtër midis pulseve (`~1.1 ms`) përfaqëson `0`. Një pauzë e gjatë (`~2.2 ms`) përfaqëson `1`.
- **Ndërprerjet në Sfond:** Marrësi i dërgon këto pulse në një pin të posaçëm harduerik të mikrokontrolluesit që aktivizon një „ndërprerje“, duke regjistruar të dhënat në sfond pa bllokuar lakun kryesor (dhe pa zënë asnjë timer harduerik).
