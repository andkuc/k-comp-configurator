---
docQuality: reviewed
sourceHash: 69d8c569
friendlyName: Dhënës Infra i Kuq (Telekomandë)
subtitle: Diodë Dërguese Infra e Kuqe 38kHz
maxReason: Përdor gjenerimin harduerik Timer2 me një instancë dhënësi.
howToConnect: Lidhe VCC→5V, GND→GND dhe DAT → një pin PWM (rekomandohet ~D3).
summary: Transmetuesi Infrakuq është një LED IR i posaçëm (gjatësi vale 940 nm) që e kthen mikrokontrolluesin tuaj në një telekomandë universale të programueshme. Në vend të dritës së dukshme, ai dërgon impulse të shpejta të padukshme për të kontrolluar televizorë, projektorë ose një MCU tjetër me marrës IR.
ideas:
  - Telekomandë universale për projektorin e klasës
  - Lojë laser-tag infra e kuqe (me Marrës IR)
  - Dërgues mesazhesh sekrete IR mes dy pllakave
flowDir: out
flow:
  - MCU
  - Sinjal Bit-Banged 38/40 kHz
  - IR LED (940 nm)
  - Pajisja e Synuar (TV / Marrës)
flowNote: Pulset me micros()/delayMicroseconds() modulojnë një bartës 38 ose 40 kHz pa asnjë konflikt me timer-at harduerikë.
hardwarePitfalls:
  - tip: Drita infrakuqe 940 nm është e padukshme për syrin; përdorni kamerën e telefonit për të parë LED-in IR duke pulsuar vjollcë.
  - warning: Lidhni gjithmonë një rezistor në seri (p.sh. 100 Ω) ose një modul IR me transistor; drejtimi direkt nga GPIO e kufizon rrezen në ~1–2 m.
---

Që drita e diellit dhe llambat e dhomës të mos e ngatërrojnë televizorin, çdo protokoll fsheh bitet brenda një vale bartëse me frekuencë të lartë:

- **Bartësi i Moduluar (`38 kHz` / `40 kHz`):** Gjatë një pulsi „mark“, **MCU** ndez dhe fik LED-in IR `38.000` herë në sekondë (NEC, Samsung, Acer) ose `40.000` herë në sekondë (Sony SIRC). Gjatë pauzës „space“, LED-i rri i fikur.
- **Bit-Banging pa Timer:** Ndryshe nga bibliotekat klasike IR që zënë `Timer2` dhe prishin PWM ose buzzer-in, ky drejtues gjeneron bartësin vetëm me `micros()` dhe `delayMicroseconds()`. Mund ta lidhni LED-in IR në **çdo pin dixhital dalës**.
- **Dallimet e Protokolleve:** NEC/Acer përdorin puls nisjeje `9 ms`, Samsung `4.5 ms`, ndërsa Sony dërgon korniza `12-bitëshe` `3` herë radhazi në `40 kHz`.
