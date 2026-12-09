---
docQuality: reviewed
sourceHash: cb6b82e2
friendlyName: Strom- & Spannungssensor
subtitle: DC-Strom-, Busspannungs- & Leistungssensor
maxReason: Standard-I²C-Adresse 0x40.
howToConnect: Verbinde VCC, GND, SCL und SDA mit einem I²C-Header (H1–H3). Den zu messenden Verbraucher IN SERIE über die grünen Schraubklemmen VIN+ / VIN− einschleifen.
summary: Der INA219 arbeitet wie ein digitales Multimeter direkt in deiner Schaltung. Er misst Spannung, Strom und den Energieverbrauch (Leistung) gleichzeitig über den I²C-Bus.
ideas:
  - Solarpanel-Leistungsmesser
  - USB- & Akku-Kapazitätstester
  - Motorlast- & Blockierüberwachung
flowDir: in
flow:
  - Stromquelle
  - 0,1-Ω-Shunt
  - INA219
  - I2C-Daten
  - MCU
flowNote: High-Side-Spannungsabfall am 0,1-Ω-Shunt und Busspannung an VIN- werden mit 128-facher Mittelung digitalisiert.
hardwarePitfalls:
  - critical: INA219 immer High-Side verdrahten ([Versorgung +] -> [VIN+ | INA219 | VIN-] -> [Last] -> [GND]); Low-Side ergibt 0,00 V Busspannung und 0,0 mW Leistung.
  - critical: Die Stromversorgung der gemessenen Last muss eine gemeinsame Masse (GND) mit MCU und INA219 teilen.
---

Ein Mikrocontroller kann nur Spannung messen, keinen Strom. Der INA219 löst dieses Problem mit zwei Hauptbestandteilen:

- **Shunt-Widerstand:** Ein `0,1-Ω`-Widerstand (Aufdruck `R100`) sitzt zwischen den Klemmen `VIN+` und `VIN-`. Der gesamte Strom zu deinem Verbraucher fließt durch diesen Widerstand.
- **Der Voltmeter-Chip (INA219):** Der Chip misst die Spannung vor und nach dem Widerstand, um festzustellen, wie viel elektrischer Druck an ihm abfällt.

**So misst er Spannung, Strom und Leistung:**

- **Busspannung (V):** Der Sensor misst die Versorgungsspannung zwischen `VIN-` und `GND`, um zu prüfen, wie viel Volt am Verbraucher ankommen.
- **Strom (mA):** Fließt Strom durch den `0,1-Ω`-Widerstand, entsteht ein winziger Spannungsabfall (Shunt-Spannung). Da der Widerstand fest bei `0,1 Ω` liegt, berechnet der Chip den Strom nach dem Ohmschen Gesetz: `Strom = Shunt-Spannung / 0,1 Ω`.
