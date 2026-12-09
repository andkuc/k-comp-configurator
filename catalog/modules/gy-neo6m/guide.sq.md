---
docQuality: reviewed
sourceHash: 91f84000
friendlyName: Marrës GPS i Vendndodhjes
subtitle: GPS Satelitor u-blox 6M NMEA
maxReason: Përdor SoftwareSerial UART — ATmega328P mund të dëgjojë vetëm një portë SoftwareSerial në të njëjtën kohë.
howToConnect: "Lidhe VCC→5V dhe GND→GND. KRYQËZO telat e të dhënave: TX i modulit → pini RX i K-Comp, dhe RX i modulit → pini TX i K-Comp (p.sh. D6/D7)."
summary: Moduli GPS NEO-6M është një marrës GPS që kap sinjale radio nga satelitët në orbitën e Tokës. Ai ju jep Pozicionin e saktë (Gjerësi/Gjatësi gjeografike), Lartësinë, Shpejtësinë dhe Orën.
ideas:
  - Shpejtësimatës & matës distance për biçikletë
  - Busull për gjueti thesari / geocaching
  - Orë dixhitale me kohë satelitore
flowDir: in
flow:
  - Satelitët
  - Antena Qeramike
  - Çipi GPS (NEO-6M)
  - Të dhëna Seriale (NMEA)
  - MCU
flowNote: Vulat kohore të satelitëve llogariten nga NEO-6M dhe transmetohen pandërprerë si fjali NMEA në 9600 baud.
hardwarePitfalls:
  - warning: Nisja e ftohtë zgjat 1 deri në 5 minuta dhe kërkon pamje të lirë të qiellit (vendosni antenën qeramike pranë dritares ose jashtë).
  - warning: "Lidhni UART kryq: GPS TX me MCU RX (p.sh. D6) dhe GPS RX me MCU TX (p.sh. D7)."
---

Moduli përmban një antenë të vogël qeramike dhe një marrës radio me ndjeshmëri të lartë.

- **Triangulimi:** Dëgjon vulat kohore të dërguara nga satelitët. Duke llogaritur sa kohë u desh sinjalit të mbërrijë te antena (time of flight) nga të paktën 3 satelitë, ai llogarit pozicionin tuaj.
- **Komunikimi:** Dërgon të dhëna te mikrokontrolluesi përmes **Komunikimit Serial**. Ai „flet“ një gjuhë të quajtur **NMEA**, të cilën biblioteka e përkthen në numra.
