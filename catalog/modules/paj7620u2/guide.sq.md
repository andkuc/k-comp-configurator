---
docQuality: reviewed
sourceHash: 7aca8873
friendlyName: Sensor i Gjesteve
subtitle: Njohje e 9 Gjesteve të Dorës
maxReason: Adresë fikse I²C 0x73.
howToConnect: Lidhe VCC, GND, SCL dhe SDA me cilindo header I²C të K-Comp (H1–H3). Lëre INT pa lidhur.
summary: PAJ7620U2 është një sensor optik që njeh nëntë gjeste 3D të dorës përmes linjës I²C të K-Comp. Ai zbulon lëvizjet Lart, Poshtë, Majtas, Djathtas, Përpara, Mbrapa, Orare, Kundërorare dhe Valëvitje pa kontakt fizik.
ideas:
  - Kontrollues pa prekje për Snake ose Pong
  - Kontrollues muzike / prezantimesh me dorë
  - Kyç magjik dere me gjeste
flowDir: in
flow:
  - Lëvizja e Dorës
  - LED IR & Matrica Optike
  - DSP i Gjesteve
  - Linja I2C
  - MCU
flowNote: Një LED IR i integruar dhe matrica CMOS ndjekin 9 gjeste të dorës deri në 240 fps.
hardwarePitfalls:
  - tip: Kryeni gjestet e dorës 5 deri 15 cm mbi lenten brenda fushës së shikimit 60° për njohje të saktë.
  - warning: Drita direkte e diellit ose llambat e forta infra të kuqe mund ta ngopin matricën CMOS dhe të humbasin gjestet.
---

Moduli kombinon një **LED infra të kuq** të integruar me një **matricë optike CMOS** për të ndjekur lëvizjen e dorës. Një **Procesor Dixhital Sinjali (DSP)** i brendshëm analizon dritën infra të kuqe të reflektuar deri në `240 fps`.
