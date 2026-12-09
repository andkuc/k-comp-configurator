---
docQuality: reviewed
sourceHash: faeafe73
friendlyName: Sensor i Lagështisë së Tokës
subtitle: Sondë Kapacitive pa Korrozion
maxReason: K-Comp ka maksimumi 2 pina analogë të jashtëm (A3 dhe A0 me S1-3 OFF).
howToConnect: Lidhe VCC→5V, GND→GND dhe AOUT → A3 (ose A0 me S1-3 OFF).
summary: Ky Sensor Kapacitiv i Lagështisë së Tokës është një sensor i fortë dhe rezistent ndaj korrozionit që mat sa ujë ka në tokë ose dhe. Ndryshe nga sensorët më të vjetër e më të lirë që kalojnë rrymë direkt nëpër tokë (gjë që i bën të ndryshken e të treten brenda pak ditësh), ky sensor vepron si një kondensator i madh, duke e bërë praktikisht të pashkatërrueshëm në përdorim normal.
ideas:
  - Monitor inteligjent bime „Më ujit!“
  - Krahasim lagështie për dy bimë (deri 2 sonda)
  - Ujitje automatike me servo
flowDir: in
flow:
  - Lagështia e Tokës
  - Gjurmët PCB (Kondensator)
  - Qarku 555 Timer
  - Tensioni Analog
  - ADC
  - MCU
flowNote: Më shumë ujë në tokë rrit kapacitetin dhe ul tensionin analog në dalje.
hardwarePitfalls:
  - warning: Ajri i thatë jep tension të LARTË analog, ndërsa uji jep tension të ULËT (kurbë e anasjelltë).
  - warning: Modulet ekonomike v1.2 ndryshojnë shumë nga njëri-tjetri; matni sondën tuaj të thatë dhe në ujë para kalibrimit.
  - critical: Futni vetëm majat e poshtme të veshura deri te vija e bardhë — mos zhytni elektronikën e sipërme ose lidhësin.
---

Sensori përdor një qark me frekuencë të lartë për të zbuluar lagështinë pa i ekspozuar kurrë pjesët metalike direkt në ujë.

- **Kapaciteti:** Dy majat e zeza që futen në dhe krijojnë një fushë elektromagnetike të padukshme. Uji ka konstantë dielektrike shumë të lartë, ndaj e ndryshon fort këtë fushë.
- **Konvertimi analog:** Një mikroçip në pllakë (tajmer `555`) mat këtë ndryshim dhe e kthen në tension analog. Sa më shumë ujë të ketë, aq më i ulët është tensioni në dalje!
