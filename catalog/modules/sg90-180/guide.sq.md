---
docQuality: reviewed
sourceHash: ddaf6c8f
friendlyName: Servomotor me Kënd (0–180°)
subtitle: Mikro Servo Pozicional (0°–180°)
maxReason: Deri në 3 servo përshtaten mirë me pinat PWM dhe kufirin 5V USB.
howToConnect: Teli portokalli → cilido pin PWM (~D9, ~D3, ~D5, ~D6, ~D10 ose ~D11), I kuq → 5V, Kafe → GND. Nëse përdor ~D9, çelësi DIP S1-6 (Buzzer) fiket.
summary: Mikro-Servo SG90 është një motor i vogël dhe i lehtë për lëvizje të sakta. Ndryshe nga një motor standard DC që rrotullohet lirisht, një servoje mund t'i thuhet saktësisht ku të drejtohet ose sa shpejt të rrotullohet. Përdoren nga krahët robotikë deri te rrotat.
ideas:
  - Krah robotik / kokë lëvizëse (2–3 servo)
  - Trarë automatik ose shpërndarës karamelesh
  - Tregues analog me akrep
flowDir: out
flow:
  - MCU
  - Teli Portokalli i Sinjalit
  - Kontrolluesi i Servos
  - Motori DC & Reduktori
  - Rrotullimi Fizik
flowNote: Gjerësia e pulsit (544–2400 µs çdo 20 ms) i tregon servos këndin ose shpejtësinë e rrotullimit.
hardwarePitfalls:
  - critical: Servot e bllokuara ose disa servo tërheqin 500–700 mA dhe mund të rinisin MCU në USB; përdorni furnizim 5V me GND të përbashkët.
  - warning: Shtyrja e krahut përtej kufijve mekanikë 0°/180° dëmton dhëmbëzorët plastikë.
---

### ⚡ Shpjegimi Elektrik

Servot kontrollohen duke dërguar një puls elektrik çdo `20ms` (`50 Hz`), i ngjashëm me një **sinjal PWM**.

- **Telat:** Servoja zakonisht ka tre tela: **Kafe (GND/0V)**, **E kuqe (Furnizim/5V)**, dhe **Portokalli (Sinjali)**.
- **Sinjali:** **MCU** dërgon pulse në telin portokalli (`544–2400 µs`). Kohëzgjatja (gjerësia) e pulsit i tregon servos çfarë këndi të mbajë ose me çfarë shpejtësie të rrotullohet.

### 🔄 Dy Lloje Servosh

Biblioteka mbështet dy sjellje të dallueshme:

1. **Pozicionale Standarde (`180°`):** Lëviz në një kënd midis `0°` dhe `180°` dhe e mban pozicionin. Përdoret për nyje, mekanizma ose timon.
2. **Rrotullim i Vazhdueshëm (`360°`):** Rrotullohet vazhdimisht si rrotë. Kontrolloni **shpejtësinë** dhe **drejtimin**, jo pozicionin.
