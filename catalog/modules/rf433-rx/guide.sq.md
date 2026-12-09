---
docQuality: reviewed
sourceHash: 3c55acb6
friendlyName: Marrës Radio 433 MHz
subtitle: Marrës RF ASK 433 MHz (MX-RM-5V)
maxReason: RadioHead RH_ASK përdor Timer1 me një instancë marrësi për pllakë.
shortWarn: Shto një tel 17.3 cm në pad-in ANT për marrje të pastër.
protoNote: Vendose në fushën e kuqe Prototyping Area për qasje të pastër dhe antenë të qëndrueshme.
howToConnect: Lidhe VCC→5V, GND→GND dhe DATA → cilido pin dixhital i lirë (p.sh. D2 ose D8).
summary: Dëgjon paketa radio 433 MHz të dërguara nga një Dhënës 433 MHz në një K-Comp tjetër ose telekomandë e thjeshtë RF.
ideas:
  - Marrës alarmi pa tela me OLED + sinjalizues
  - Hapës porte/garazhi me servo
  - Ekran i brendshëm për sensor të jashtëm
flowDir: in
flow:
  - Valë radio 433 MHz
  - Antenë 17.3 cm
  - Marrësi RF + Amp
  - Pini dixhital DATA
  - K-Comp V2 (RH_ASK)
flowNote: "Hyrje dixhitale (njëdrejtimëshe): lidhni DATA te çdo pin dixhital i lirë; dy pinat e mesit DATA janë identikë."
hardwarePitfalls:
  - tip: Saldo një tel të drejtë 17.3 cm në pad-in ANT për marrje të pastër.
  - warning: Përdor Timer1 (shmang kombinimin me Servo në të njëjtën pllakë nëse vëren dridhje).
  - tip: Mbajeni marrësin larg motorëve nëse ulet rrezja — qarqet me zhurmë elektrike mund të pengojnë sinjalin 433 MHz.
---

Ky marrës radio 433.92 MHz ASK/OOK dëgjon vazhdimisht sinjalet me amplitudë të moduluar nga një transmetues 433 MHz. Qarku rezonues LC dhe amplifikatori i tij kapin valën bartëse përmes antenës dhe e kthejnë praninë e saj në impulse dixhitale HIGH/LOW në pinin DATA. Meqë zhurma e ambientit krijon impulse të rastësishme në gjendje qetësie, biblioteka RH_ASK filtron sinjalin dhe pranon vetëm paketa me preambulë dhe kontroll të saktë.
