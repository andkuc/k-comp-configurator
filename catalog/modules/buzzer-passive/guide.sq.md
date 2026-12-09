---
docQuality: reviewed
sourceHash: a68fe3c6
friendlyName: Zile Pasive (Buzzer)
subtitle: Transduktor Piezo PWM për Tone & Melodi
maxReason: Deri në 2 zile pasive (tone() në ATmega328P përdor Timer2 për një frekuencë në të njëjtën kohë).
howToConnect: Lidhe SIG (+) në një pin PWM/dixhital dhe GND (−) në masë.
summary: Transduktor pasiv piezo që luan frekuenca dhe melodi të ndryshme përmes valës katrore (tone / PWM).
ideas:
  - Sirenë alarmi
  - Sinjal ndihme parkimi
  - Melodi loje retro
flowDir: out
flow:
  - Timer / PWM i MCU
  - Valë katrore (Hz)
  - Disku piezo
  - Tingulli
flowNote: Lidhni SIG në një pin PWM/digjital dhe kontrollojeni me tone() ose PWM.
hardwarePitfalls:
  - tip: Zilja pasive kërkon frekuencë me valë katrore (tone() / PWM) — një sinjal DC HIGH nuk prodhon tingull.
  - tip: Mos e ngatërroni me zilen aktive (e cila ka oshilator të brendshëm dhe luan vetëm një ton fiks).
  - tip: Në ATmega328P, tone() përdor Timer2 — shmangni PWM njëkohësisht në D3/D11.
---

Zilja pasive piezo përmban një disk piezoelektrik pa oshilator të brendshëm — frekuenca PWM / tone() nga mikrokontrolluesi përcakton drejtpërdrejt lartësinë e tingullit.
