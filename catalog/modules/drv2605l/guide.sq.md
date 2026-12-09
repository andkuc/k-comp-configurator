---
docQuality: reviewed
sourceHash: cc91e822
friendlyName: Drejtues Haptik (Dridhje)
subtitle: Drejtues Efektesh Haptike I²C + Motor ERM
maxReason: Adresë fikse I²C 0x5A.
howToConnect: Lidhe VIN, GND, SCL dhe SDA me cilindo header I²C të K-Comp (H1–H3). Telat e motorit të vogël lidhen te pad-et +/− të drejtuesit.
summary: Moduli DRV2605L është një Koprocesor Harduerik. Detyra e tij është të menaxhojë fizikën e motorit. Ai përmban një memorie të brendshme (ROM) plot me profile të paraprogramuara — si kurba e saktë e tensionit për të simuluar një „klik“ mekanik, një „goditje të dyfishtë“ ose një „rrahje zemre“.
ideas:
  - Kontrollues lojërash me dridhje
  - Kohëmatës i heshtur / sinjalizues Morse
  - Navigator taktil për aksesueshmëri
flowDir: out
flow:
  - MCU
  - Linja I2C (0x5A)
  - Kontrolluesi DRV2605L & ROM
  - Amplifikatori
  - Motori (OUT)
  - Dridhja Fizike
flowNote: Impulsi aktiv i nisjes dhe frenimi me polaritet të kundërt shndërrojnë profilet ROM ose audion (pini IN) në efekte të qarta.
hardwarePitfalls:
  - critical: Në modalitetin Audio-to-Vibe, burimi i audios duhet të ketë masë të përbashkët (GND) me MCU, përndryshe motori nuk reagon.
  - warning: DRV2605L ka adresë fikse I2C 0x5A, ndaj vetëm një modul mund të lidhet në një linjë I2C pa multiplekser.
---

### ⚡ Shpjegimi Elektrik: PWM kundrejt Drejtimit Aktiv

- **PWM i thjeshtë (Mënyra e vjetër):** Me një transistor bazik, **MCU** pulson energjinë manualisht (`PWM`). Kur fiket, pesha e motorit ngadalësohet avash, duke krijuar një dridhje të „butë“ e të paqartë.
- **Drejtimi Aktiv:** **DRV2605L** zëvendëson transistorin me një qark amplifikatori aktiv. Për një „Klik“ të mprehtë, ai jep një impuls të shkurtër tensioni (overdrive) për ta lëvizur motorin menjëherë dhe më pas kthen polaritetin elektrik për ta frenuar pastër.

### 🧠 Koncepti Bazë: Modalitetet e Memories ROM

Për të përdorur këtë çip, e konfiguroni në një nga tre modalitetet e punës:

- **Modaliteti ROM:** Çipi luan profile të paraprogramuara nga memoria (Biblioteka ERM 1). Mund të lidhni disa efekte (si `VIBE_RAMP_UP_SHORT`) radhazi në deri në 8 vende sekuence (`0`–`7`).
- **Modaliteti Audio:** Çipi përdor një algoritëm filtri të brendshëm për të kthyer një sinjal audio analog nga pini `IN` në dridhje taktile.
- **Modaliteti në Kohë Reale (RTP):** Anashkalon memorien ROM, duke ju lejuar të dërgoni nivele të drejtpërdrejta fuqie për dridhje me kohëzgjatje të lirë.
