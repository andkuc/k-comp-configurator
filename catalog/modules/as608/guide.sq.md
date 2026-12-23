---
docQuality: reviewed
sourceHash: 44835889
friendlyName: Skaner i Gjurmëve të Gishtave
subtitle: Skaner Optik Biometrik i Gjurmëve
maxReason: Përdor SoftwareSerial UART (vetëm një marrës aktiv mbështetet pastër në AVR).
howToConnect: Lidhe V+→3.3V (kurrë 5V) dhe GND→GND, pastaj kryqëzo TX → RX i K-Comp dhe RX → TX i K-Comp. Edhe pini RX i sensorit duron vetëm 3.3V, prandaj në një pllakë 5V si K-Comp V2 vendos një ndarës tensioni (p.sh. 1.5kΩ / 3kΩ) në këtë linjë ose përdor slotin wireless 3.3V.
summary: AS608 është një skaner biometrik optik. Ai ka një Procesor Dixhital Sinjalesh (DSP) të brendshëm që analizon gjurmën e gishtit, e shndërron gjeometrinë e saj në një model matematikor 512-bajtësh dhe e ruan në memorien e vet flash.
ideas:
  - Kuti thesari ose dollap biometrik
  - Çkyçje sekrete për PC (me CH9329)
  - Alarm aksesi me shumë përdorues
flowDir: in
flow:
  - Blici LED
  - Kapja e Imazhit
  - Matematika DSP
  - Paketa UART
  - MCU
flowNote: DSP-ja e brendshme e kthen gjurmën e gishtit në një shabllon 512-bajtësh të ruajtur në flash-in e sensorit.
hardwarePitfalls:
  - critical: Çipi AS608 punon rreptësisht në 3.3V; lidhja e VCC ose linjave UART me 5V e djeg sensorin menjëherë.
  - critical: "Komunikimi serial kryqëzohet: lidhni RX e MCU me TX e sensorit dhe TX e MCU me RX e sensorit në portën 3.3V."
  - warning: Gjatë ndriçimit LED dhe krahasimit DSP, moduli tërheq deri në ~120 mA rrymë kulmore.
---

Moduli komunikon përmes linjës serike (UART). Kur merr komandë, një LED i ndritshëm ndriçon prizmin prej qelqi. Procesori i brendshëm kap imazhin, hartëzon matematikisht veçoritë (skajet dhe degëzimet e vijave) dhe i krahason me bazën e brendshme të të dhënave.

- **Furnizimi me Energji:** Çipi i silicit punon rreptësisht në **3.3V**, që do të thotë se lidhja e `VCC` në një burim `5V` e djeg menjëherë.
- **Konsumi i Rrymës:** Kur ndizet LED-i dhe procesori kryen llogaritjet, sensori tërheq deri në `~120 mA`.
