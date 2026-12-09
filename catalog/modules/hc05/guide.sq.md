---
docQuality: reviewed
sourceHash: a83ccc14
friendlyName: Modul Bluetooth
subtitle: Bluetooth 2.0 Serial (Fole e Integruar)
maxReason: Futët drejtpërdrejt në folenë e vetme Wireless në pllakë (nuk ndahet me ESP-8266).
shortWarn: Përdor folenë e integruar wireless (S1-7 & S1-8 ON → rezervon D6/D7).
howToConnect: Fute drejtpërdrejt në folenë e dedikuar HC-05 në pllakën K-Comp — nuk duhen tela jumper! Sigurohu që çelësat DIP S1-7 dhe S1-8 janë NDEZUR (ON).
summary: Shton komunikim klasik serial Bluetooth që të dërgosh komanda nga një aplikacion Android në K-Comp ose të shfaqësh të dhëna sensorësh në telefon.
ideas:
  - Makinë robotike e kontrolluar nga telefoni
  - Panel sensorësh pa tela në smartphone
  - Kontrollues LED / sinjalizuesi me Bluetooth
flowDir: bi
flow:
  - K-Comp V2
  - Sloti D6/D7 (S1-7,8)
  - Çipi Bluetooth HC-05
  - Radio 2.4 GHz
  - Smartphone / PC
flowNote: "Sloti i integruar Wireless (dydrejtimësh): nuk duhen tela jumper — vetëm ndizni DIP S1-7 dhe S1-8."
hardwarePitfalls:
  - warning: Përdor D6 dhe D7 brenda pllakës përmes S1-7 & S1-8.
  - tip: Nuk mund të vendoset në të njëjtën kohë me modulin Wi-Fi ESP-8266.
  - tip: Kodi PIN standard i Bluetooth është zakonisht 1234 ose 0000.
  - tip: Nëse teksti nga aplikacioni i telefonit injorohet, aktivizoni "CR+LF" në cilësimet e terminalit Bluetooth.
---

HC-05 është një urë serike Bluetooth 2.4 GHz. Çipi i tij radio kthen bajtet serike UART 9600 baud nga K-Comp në paketa Bluetooth për telefonin ose kompjuterin dhe anasjelltas. Futja direkte në slotin e integruar të K-Comp lidh automatikisht ushqimin dhe linjat TX/RX te D6/D7 përmes çelësave DIP S1-7 dhe S1-8.
