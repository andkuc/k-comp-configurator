---
docQuality: reviewed
sourceHash: b5e2ab11
friendlyName: Sensor Gazi i Cilësisë së Ajrit
subtitle: NH3, NOx, CO2, Benzen & Tym
maxReason: Ngrohësi i brendshëm tërheq ~150mA dhe K-Comp ka vetëm 2 pina analogë të lirueshëm (A3, A0).
howToConnect: Lidhe VCC→5V, GND→GND dhe AO (Dalja Analoge) → A3 (ose A0 nëse DIP S1-3 Potenciometri është OFF). Lëre DO pa lidhur.
summary: "Seria MQ janë sensorë kimikë të krijuar për të zbuluar lloje specifike gazrash dhe ndotjen e ajrit. Të gjithë ndajnë të njëjtin dizajn harduerik dhe janë grupuar në një bibliotekë të unifikuar (që mbështet deri në 4 sensorë njëkohësisht, duke përfshirë MQ-2, MQ-3, MQ-7 dhe MQ-135). MQ-2 (Tym & Gazra të Djegshëm): Zbulon tym, butan dhe propan. Ndërtoni një alarm. MQ-3 (Avull Alkooli): Zbulon etanolin dhe avujt e alkoolit. Ndërtoni një „alkooltestues“. MQ-135 (Cilësia e Ajrit): Zbulon përbërje organike avulluese (VOC) dhe ajër të ndenjur. I përgjigjet pyetjes së thjeshtë: „A është ajri i pastër, apo duhet të hapim një dritare?“"
ideas:
  - Sinjal „Hap dritaren!“ në klasë
  - Semafor i cilësisë së ajrit në OLED
  - Detektor parfumi / deodoranti
flowDir: in
flow:
  - Ajri i Ndotur
  - Shtresa Kimike
  - Rënia e Rezistencës
  - ADC
  - MCU
flowNote: Shtresa e ngrohur e dioksidit të kallajit ul rezistencën kur janë të pranishme gazrat e synuar.
hardwarePitfalls:
  - critical: Ngrohësi i brendshëm 5V arrin deri në 200 °C dhe kërkon të paktën 20 minuta për t'u stabilizuar.
  - warning: Çdo sensor MQ tërheq ~800 mW (~160 mA në 5V) për ngrohje; furnizoni mjaftueshëm kur përdorni disa sensorë.
  - warning: Kalibrimi në ajër të ndotur e vendos 'ajrin e keq' si 0% — kalibroni gjithmonë në ajër të pastër jashtë.
---

Brenda kapakut metalik të një sensori MQ ndodhet një element i vogël ngrohës dhe një shtresë kimike. Kur gazrat e synuar godasin shtresën e nxehtë, rezistenca elektrike e sensorit bie.

**Këta sensorë duhet të NGROHEN mirë për të punuar siç duhet.** Kur i lidhni për herë të parë, leximet do të luhaten derisa ngrohësi të arrijë temperaturën e punës (deri në `200°C`).
