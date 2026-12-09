---
docQuality: reviewed
sourceHash: 7864c6d5
friendlyName: Sensor i Spektrit të Dritës
subtitle: Sensor Spektral me 14 Kanale (380–1000nm)
maxReason: Adresë fikse I²C 0x39.
howToConnect: Lidhe VIN, GND, SCL dhe SDA me cilindo header I²C të K-Comp (H1–H3).
summary: Sensori Spektral AS7343 është një sensor drite dhe ngjyrash. Ndryshe nga një kamerë që sheh vetëm të Kuqe, të Gjelbër dhe Blu, ai zbulon 14 gjatësi vale specifike të dritës, nga Ultravjollca e padukshme (UV) deri te Infra e Kuqja e Afërt (NIR). Përdoret për të analizuar „gjurmën e gishtit“ fizike të dritës që reflektohet nga një objekt.
ideas:
  - Analizues i shëndetit të bimëve / gjetheve
  - Klasifikues ngjyrash për pije ose karamele
  - Testues i spektrit të llambave LED
flowDir: in
flow:
  - Drita
  - Filtrat Optikë
  - Fotodiodat
  - Linja I2C
  - MCU
flowNote: Auto-SMUX 18-kanalësh lexon 11 banda të dukshme (405–745 nm), dritën Clear dhe NIR 855 nm.
hardwarePitfalls:
  - warning: Mbajtja e një objekti me shkëlqim ngjitur me lenten reflekton LED-in e bardhë drejt sensorit dhe e verbëron; mbajeni në kënd të lehtë 2–3 cm larg.
  - warning: AS7343 ka adresën fikse I2C 0x39; vetëm një modul mund të lidhet drejtpërdrejt në të njëjtën linjë I2C.
---

Sensori përmban një rrjet fotodiodash. Mbi këto dioda ndodhen filtra optikë (si dritare të vogla xhami) që lejojnë të kalojnë vetëm ngjyra shumë specifike drite.

- **Auto-Multipleksimi:** Meqë ka shumë „dritare“, çipi duhet ta ndërrojë shpejt lidhjen e tij të brendshme para-mbrapa për t'i lexuar të gjitha ngjyrat.
- **Elektriku i Dorës:** Pllaka përfshin gjithashtu një LED të bardhë të ndritshëm. Duke ndriçuar objektin me këtë dritë të bardhë të pastër dhe duke matur çfarë reflektohet, mund të gjeni ngjyrën e objektit.
