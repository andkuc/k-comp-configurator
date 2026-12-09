---
docQuality: reviewed
sourceHash: 45fc6bda
friendlyName: Radar Lëvizjeje me Shumë Objektiva
subtitle: Radar 24GHz Gjurmues XY (3 Persona)
maxReason: Përdor SoftwareSerial UART (një marrës SoftwareSerial në ATmega328P).
shortWarn: Ul shpejtësinë baud të radarit në ≤19200 për AVR SoftwareSerial.
howToConnect: Lidhe 5V→5V, GND→GND dhe kryqëzo TX → RX i K-Comp dhe RX → TX i K-Comp në header-in 4-pinësh.
summary: Gjurmon drejtpërdrejt pozicionin X/Y dhe shpejtësinë e deri në 3 personave në lëvizje njëkohësisht me radar 24 GHz — mund të vizatosh pika radari live në OLED!
ideas:
  - Ekran radari sci-fi live në OLED
  - Alarm dhome me zona
  - Dritë me servo që të ndjek automatikisht
flowDir: in
flow:
  - Deri 3 persona
  - Antena 24 GHz
  - DSP X/Y i radarit
  - UART (kryq)
  - K-Comp V2
flowNote: "UART serik: lidhni kryq TX ↔ RX; ulni baud rate në ≤19200 për lexim të qëndrueshëm në ATmega328P."
hardwarePitfalls:
  - warning: Si te LD2410C, ul shpejtësinë baud në ≤19200 për AVR SoftwareSerial.
  - tip: Më i miri në gjurmimin e personave në lëvizje brenda një koni 6 metra.
  - tip: Montojeni radarin drejt dhomës pa objekte metalike direkt përpara antenave të arta.
---

HLK-LD2450 është një radar 24 GHz për shumë objektiva me disa antena marrëse në pllakë. Duke krahasuar kohën e kthimit të jehonës (distancën) dhe diferencat e vogla të fazës midis antenave (këndin e mbërritjes), procesori i brendshëm i radarit gjurmon koordinatat 2D X/Y dhe shpejtësinë deri në tre persona në lëvizje brenda 6 metrave, duke i dërguar kornizat vazhdimisht përmes lidhjes serike UART.
