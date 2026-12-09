---
docQuality: reviewed
sourceHash: 723aae06
friendlyName: Sensor RGB i Ngjyrave
subtitle: Kolorimetër RGB + Dritë e Pastër
maxReason: Adresë fikse I²C 0x29 (nuk mund të ndryshohet).
howToConnect: Lidhe VIN, GND, SCL dhe SDA me cilindo header I²C të K-Comp (H1–H3). Lëri LED, INT dhe 3V3 pa lidhur.
summary: Moduli TCS34725 është një sensor optik që mat përbërjen e dritës. Ndryshe nga një sensor i thjeshtë drite (që mat vetëm errësirë vs. dritë), ky çip përmban një rrjet fotodiodash mikroskopike të mbuluara me filtra fizikë xhami të kuq, të gjelbër dhe blu.
ideas:
  - Ndarës ngjyrash për karamele
  - Lojë kuizi me ngjyra
  - Robot ndjekës i zonave me ngjyra
flowDir: in
flow:
  - Objekti
  - Drita e Reflektuar
  - Filtrat RGB
  - ADC
  - Linja I2C
  - MCU
flowNote: Fotodiodat RGBC me filtër bllokues IR matin dritën e reflektuar nga LED-i i bardhë në bord.
hardwarePitfalls:
  - warning: Nëse vlerat e ngjyrës janë të rastësishme ose afër zeros, objekti është shumë larg; mbajeni 5 deri 15 mm mbi lenten e zezë.
  - warning: TCS34725 përdor adresën fikse I2C 0x29; kujdes nga përplasjet e adresës me sensorët lazer ToF në të njëjtën linjë.
---

- **„Grila e Kamerës“ (Koha e Integrimit):** Sensori punon si një kamerë dixhitale. Për të matur ngjyrën, ai hap një „grilë“ elektronike të brendshme, mbledh dritë për një kohë të caktuar (p.sh. `100 milisekonda`) dhe pastaj e mbyll.
- **Skanimi Aktiv (LED-i i Bardhë):** Për të lexuar ngjyrën e një objekti të ngurtë (si një kub Lego), sensori e ndriçon objektin me dritë të bardhë të pastër dhe mat cilat ngjyra reflektohen në lente.
