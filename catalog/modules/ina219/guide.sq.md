---
docQuality: reviewed
sourceHash: cb6b82e2
friendlyName: Sensor i Rrymës & Tensionit
subtitle: Sensor i Rrymës DC, Tensionit & Fuqisë
maxReason: Adresë standarde I²C 0x40.
howToConnect: Lidhe VCC, GND, SCL dhe SDA me cilindo header I²C (H1–H3). Lidhe pajisjen që mat NË SERI përmes terminalit të gjelbër VIN+ / VIN−.
summary: INA219 sillet si një multimetër dixhital i integruar drejtpërdrejt në qarkun tuaj. Ai mat tensionin, rrymën dhe konsumin e energjisë (fuqinë) në të njëjtën kohë përmes linjës I²C.
ideas:
  - Matës i fuqisë së panelit diellor
  - Testues i kapacitetit USB / baterisë
  - Monitor i ngarkesës së motorit
flowDir: in
flow:
  - Burimi i Energjisë
  - Shunt 0.1 Ω
  - INA219
  - Të dhëna I2C
  - MCU
flowNote: Rënia e tensionit mbi shuntin High-Side 0.1 Ω dhe tensioni i linjës VIN- dixhitalizohen me mesatarim harduerik 128x.
hardwarePitfalls:
  - critical: Lidhni gjithmonë INA219 në High-Side ([Furnizim +] -> [VIN+ | INA219 | VIN-] -> [Ngarkesë] -> [GND]); lidhja Low-Side jep 0.00 V dhe 0.0 mW.
  - critical: Furnizimi i ngarkesës së matur duhet të ndajë tokëzim të përbashkët (GND) me MCU-në dhe INA219.
---

Një mikrokontrollues mund të matë vetëm tensionin, jo rrymën. INA219 e zgjidh këtë me dy pjesë kryesore:

- **Rezistori Shunt:** Një rezistor `0.1 Ω` (me shënimin `R100`) ndodhet midis terminaleve `VIN+` dhe `VIN-`. E gjithë rryma që shkon te komponenti juaj kalon përmes këtij rezistori.
- **Çipi Voltmetër (INA219):** Çipi mat tensionin para dhe pas rezistorit për të parë sa presion elektrik bie mbi të.

**Si mat tensionin, rrymën dhe fuqinë:**

- **Tensioni i Linjës (V):** Sensori mat tensionin e furnizimit midis `VIN-` dhe `GND` për të kontrolluar sa Volt arrijnë te konsumatori.
- **Rryma (mA):** Kur rryma kalon nëpër rezistorin `0.1 Ω`, shkakton një rënie të vogël tensioni (tensioni shunt). Meqë rezistenca është fikse `0.1 Ω`, çipi përdor Ligjin e Omit për të llogaritur rrymën: `Rryma = Tensioni Shunt / 0.1 Ω`.
