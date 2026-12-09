---
docQuality: reviewed
sourceHash: b56cd477
friendlyName: Sensor EKG i Sinjalit të Zemrës
subtitle: Elektrokardiogram me 1 Kanal (EKG)
maxReason: Një modul i vetëm EKG me 1 pin analog + 2 dixhitalë dhe ushqim strikt 3.3V.
shortWarn: VETËM 3.3V (5V e shkatërron çipin)! Përdor laptopin me bateri kur mban elektrodat.
protoNote: Vendose në fushën e kuqe Prototyping Area për ta mbajtur të qëndrueshme lidhjen 3.3V dhe prizën e elektrodave.
howToConnect: STRIKT lidhe 3.3V → K-Comp 3.3V (KURRË 5V!), GND→GND, OUTPUT→A3 dhe LO+/LO− në dy pina dixhitalë (p.sh. D7/D6) për zbulimin e shkëputjes së elektrodave.
summary: Mat sinjalet e vogla elektrike të zemrës (elektrokardiogram / EKG) përmes elektrodave ngjitëse, si një monitor zemre spitalor!
ideas:
  - Grafik EKG live në Serial Plotter
  - Monitor zemre në kohë reale në OLED
  - Alarm i shkëputjes së elektrodave
flowDir: in
flow:
  - Biosinjali (~1 mV)
  - 3 Elektroda me xhel
  - Amplifikatori AD8232
  - Analog OUT + LO+/LO−
  - ADC + Dixhital K-Comp
flowNote: "Analog + 2 Hyrje Dixhitale: rreptësisht 3.3V! OUTPUT → pin analog; LO+ / LO− → pina dixhitalë për kontroll elektrodash."
hardwarePitfalls:
  - critical: "RREZIK: 5V e shkatërron menjëherë çipin AD8232 — verifiko 3.3V dy herë!"
  - tip: "SIGURI: Shkëpute GJITHMONË karikuesin e laptopit (puno VETËM ME BATERI) kur mban elektroda EKG!"
  - tip: Qëndroni pa lëvizur gjatë matjes — tensionimi i muskujve krijon zhurmë që mbulon valën EKG.
---

Çdo rrahje zemre krijon valë bio-elektrike shumë të dobëta (~1 mV) në lëkurë — tepër të vogla dhe me zhurmë për t’u matur direkt. AD8232 është një amplifikator i specializuar instrumentimi (rreptësisht 3.3V!) që përmes tre elektrodave me xhel (RA, LA, RL) zmadhon diferencën e tensionit, eliminon zhurmën 50 Hz të rrjetit dhe nxjerr valën e pastër EKG 0–3.3V në OUTPUT, ndërsa LO+ / LO− sinjalizojnë elektrodat e shkëputura.
