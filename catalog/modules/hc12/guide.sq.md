---
docQuality: reviewed
sourceHash: 31133cf6
friendlyName: Marrës-Dhënës Radio me Rreze të Gjatë
subtitle: Transceiver UART 433MHz me Rreze të Gjatë
maxReason: Përdor SoftwareSerial UART; një modul radio për pllakë K-Comp.
howToConnect: Lidhe VCC→5V, GND→GND dhe kryqëzo TXD → RX i K-Comp dhe RXD → TX i K-Comp. Lëre SET pa lidhur për mesazhe normale.
summary: Si një walkie-talkie për të dhëna teksti — lejon dy pllaka K-Comp të dërgojnë mesazhe te njëra-tjetra nëpër klasë ose oborrin e shkollës (qindra metra)!
ideas:
  - Chat pa tela me dy pllaka (me CardKB)
  - Stacion moti i jashtëm + ekran i brendshëm
  - Lojë Tic-Tac-Toe pa tela me 2 lojtarë
flowDir: bi
flow:
  - K-Comp A
  - UART (9600 kryq)
  - HC-12 + Antena 433 MHz
  - Valë radio
  - HC-12 → K-Comp B
flowNote: "UART serik (dydrejtimësh): kërkon 2 pllaka K-Comp për testim; lidhni kryq TXD → RX dhe RXD → TX."
hardwarePitfalls:
  - tip: Sigurohu që antena spirale prej bakri është lidhur para transmetimit.
  - tip: Nëse disa grupe testojnë në të njëjtën dhomë, ndrysho kanalin me komanda AT!
  - tip: Aktivizoni CR+LF (rresht i ri \n) në terminal që funksionet e pranimit të dallojnë fundin e mesazhit.
---

Dy module HC-12 funksionojnë si radiomarrës-dhënës (walkie-talkie) për tekst dixhital. Kur K-Comp dërgon 1 dhe 0 me 9600 baud te TX, çipi radio i modulon në valë 433 MHz përmes antenës spirale. Një HC-12 i dytë i kap këto valë, i kthen sërish në pulse serike dhe i dërgon në pinin RX të K-Comp tjetër.
