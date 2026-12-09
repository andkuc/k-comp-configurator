---
docQuality: reviewed
sourceHash: 3b5dc67f
friendlyName: Sensor i Dritës UV
subtitle: Sensor Spektral UV-A, UV-B & UV-C
maxReason: Adresë standarde I²C 0x74.
howToConnect: Lidhe VCC, GND, SCL dhe SDA me cilindo header I²C të K-Comp (H1–H3). Lëre REA pa lidhur.
summary: "AS7331 është një sensor dixhital me saktësi të lartë për matjen e rrezatimit ultravjollcë (UV). Ai ndan dritën që kap në tri bandat kryesore UV: UV-A (dritë e zezë/plakje), UV-B (djegie nga dielli) dhe UV-C (sterilizim), duke dhënë matje të nivelit shkencor të intensitetit të dritës."
ideas:
  - Testues i kremit të diellit / syzeve UV
  - Stema paralajmëruese e indeksit UV
  - Detektor i elektrikut UV
flowDir: in
flow:
  - Drita UV
  - Filtri Optik
  - Fotodioda
  - ADC
  - Të dhëna I2C
  - MCU
flowNote: Tre filtra optikë të dedikuar ndajnë UV-A, UV-B dhe UV-C në lexime dixhitale të kalibruara.
hardwarePitfalls:
  - tip: Xhami i dritareve vepron si mur tullash për rrezatimin UV, duke bllokuar pothuajse 100% të UV-B dhe UV-C brenda.
  - warning: Në diell direkt, drita e fortë e dukshme rrjedh lehtë përmes filtrit të xhamit duke dhënë ~10 µW/cm² në UV-C.
---

Brenda çipit ndodhen filtra optikë mikroskopikë prej xhami të ngjyrosur posaçërisht. Këta filtra bllokojnë dritën e dukshme dhe lejojnë vetëm gjatësi vale specifike UV të arrijnë te fotodioda e vogël.

- **Rrezatimi (Irradiance):** Mat **intensitetin absolut** të dritës UV në mikrovat për centimetër katror (`µW/cm²`).
- **Saktësia Dixhitale:** Përpunon ngarkesat e vogla elektrike të fotodiodave brenda çipit me një ADC me rezolucion të lartë dhe i kthen në sinjal dixhital të qëndrueshëm.
