# Shield PCB — Physical 2D/3D Module Model Status

Central tracking list for bringing all 50 external catalog modules (`catalog/modules/<id>/`) to exact physical 2D Shield footprints, scale-accurate `module.svg` artwork, and realistic lightweight Three.js 3D models.

> **Progress:** **34 / 50** modules fully modeled (`bmi160`, `bmp280`, `aht10`, `oled-ssd1306`, `ina219`, `gy302`, `vl53l1x`, `tcs34725`, `max30102`, `hx711`, `tb6612fng`, `hc-sr04`, `joystick-2axis`, `ad8232`, `as7331`, `as7343`, `drv2605l`, `paj7620u2`, `pn532`, `gy-neo6m`, `hc12`, `rf433-rx`, `rf433-tx`, `ld2410c`, `ld2450`, `mq2`, `mq3`, `mq7`, `mq135`, `ky039`, `ir-rx`, `ir-tx`, `buzzer-passive`, `potentiometer`) · **2** Shield-mountable breakout PCBs pending · **14** onboard-slot, cable-only, or discrete-equivalent modules (no PCB socket needed).  
> **Step-by-Step Playbook:** See [`docs/howto/model-shield-module-3d.md`](./howto/model-shield-module-3d.md) for the complete 5–10 min workflow, SVG↔3D coordinate formulas, copy-paste JSON template, and automated test registration.

---

## 1. Golden Physical Modeling Standard

Every module marked **Done** satisfies all of the following criteria (automatically verified by `src/__tests__/integrity.test.ts` and `src/__tests__/shield-3d.test.ts`):

1. **Exact Uniform Scale (`module.svg`):**
   - Pick one uniform scale `scalePxPerMm` identical in X and Y (e.g., `10.0 px/mm` for compact ~10–18 mm breakouts; `7.5–8.0 px/mm` for ~18–21 mm breakouts; `5.4–6.5 px/mm` for ~22–34 mm breakouts). Keep the existing `viewBox` and header side of the Workbench card and pick `S` so the real PCB fits inside it.
   - Center the PCB outline around `(cx, cy)` with exact width `widthMm × scale` and height `heightMm × scale`.
   - Inkscape-safe: zero `<filter>` elements, zero `"Arduino"` text, clean copper pads and mounting-hole rings at exact physical positions.
2. **Zero-Drift `svgCropRect` + `pinAnchors` (`module.json`):**
   - `shieldBridge.physicalMm.svgCropRect` matches `{ x: cx - w/2, y: cy - h/2, w: widthMm * scale, h: heightMm * scale }`, keeping `(crop.w / crop.h)` equal to `(widthMm / heightMm)` within `0.01`.
   - Every electrical pin in `pinAnchors[id]` matches `(cx + xMm * scale, cy + yMm * scale)` within `0.15 px` so 3D through-hole pins pierce the exact center of the SVG copper pads.
3. **Complete Physical Geometry (`shieldBridge.physicalMm`):**
   - `widthMm`, `heightMm`, `thicknessMm` (typically `1.6`), `standoffHeightMm` (the `8.5 mm` female socket; the core puts the module PCB on the `2.54 mm` male-header insulator above it, `11.04 mm`; `solder-on-shield` drops the socket), `maxHeightMm` (flat: `standoffHeightMm + 2.54 + thicknessMm` + tallest top body; upright: see the how-to), `pcbColorHex`.
   - `pins[]`: **all** physical PCB header holes (including non-wired `NC` / `3V3` / `CSB` / `SDO` pins so footprints and 3D pin rows match the real hardware 1:1).
   - `mountingHoles[]`: exact hole coordinates and diameters (`M2`, `M2.5`, `M3`), extruded cleanly through the 3D PCB mesh.
   - `topBodies3d[]`: lightweight primitive boxes/cylinders (sensor cans, OLED bezels, screw terminals, ICs, SMD caps) positioned in exact local mm coordinates (`xMm`, `yMm`, `wMm`, `dMm`, `hMm`).

---

### Mount modes (`#175`)

Each module has one list of mount modes. `moduleMountModes` (`src/core/shield/mount-modes.ts`) gives it to the live sync, the inspector and the coach:

| Modules | Mount modes (default first) | From |
| :--- | :--- | :--- |
| The 34 modules in section 2 | socket, direct solder, cable | pin table (`physicalMm.pins`) |
| `ch9329`, `tft-gc9a01` (section 3) | socket, direct solder, cable | `shieldBridge.mountModes` |
| The 11 cable modules in section 4 | cable | no pin table and no `mountModes` |
| `hc05`, `esp8266`, `dc-motor` | none, never on the Shield | wireless slot of the board, no pins |

A project that has another mode gets the default one at the next sync. The inspector shows a single mode as text, and the coach only advises modes in the list.

---

## 2. Completed Modules (`34 / 50`)

| Module ID | Name | Bus | PCB Size (mm) | Physical Pins | Mounting Holes | Scale (`px/mm`) | 3D Details | Status |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :--- | :---: |
| `bmi160` | GY-BMI160 (6-Axis IMU) | I²C | `13.2 × 18.0` | `12` (7R + 5L, 10.16 mm row pitch) | 2× M2 | `10.0` | BMI160 LGA-14 IC, 662K LDO, SMD caps | `done` |
| `bmp280` | BMP280 (Barometer) | I²C | `11.5 × 15.2` | `6` (right edge, 2.54 mm) | 2× M2.5 | `10.0` | Silver metal sensor can, 662K LDO, SMD caps | `done` |
| `aht10` | AHT10 (Temp & Humidity) | I²C | `10.5 × 15.2` | `4` (bottom edge, 2.54 mm) | 1× M3 | `10.0` | White AHT10 sensor housing, 662K LDO, SMD caps | `done` |
| `oled-ssd1306` | OLED SSD1306 128×64 | I²C | `27.3 × 27.8` | `4` (top edge, 2.54 mm) | 4× M2 | `5.4` | 4-sided raised OLED bezel (SVG artwork visible, glass only for section and collisions), copper FPC ribbon | `done` |
| `ina219` | INA219 Power Monitor | I²C | `25.4 × 22.3` | `6` (bottom edge, 2.54 mm) | 4× M2.5 | `6.4` | Green 2P 5.08 mm screw terminal + screws, R100 shunt, SOIC-8 IC | `done` |
| `gy302` | GY-302 (BH1750 Lux) | I²C | `18.5 × 13.9` | `5` (left short edge, 2.54 mm) | 2× M3 | `8.0` | BH1750 WSOF6 between the holes, 662K LDO, pull-ups, SMD caps | `done` |
| `vl53l1x` | VL53L1X (TOF0400C) | I²C | `20.5 × 13.0` | `6` (bottom edge, from the sensor side `SHUT INT SCL SDA GND VIN`, 2.54 mm) | 2× M2 | `8.0` | VL53L1X package + emitter/receiver windows, LDO, pull-ups, SMD caps | `done` |
| `tcs34725` | TCS34725 RGB Color | I²C | `20.5 × 20.5` | `7` (bottom edge incl. `3V3`, 2.54 mm) | 2× M2.5 | `8.0` | White 3528 LED + phosphor, RGBC DFN sensor, 3.3 V LDO, 2× SOT-23 FETs | `done` |
| `max30102` | MAX30102 Pulse Oximeter | I²C | `15.7 × 20.8` | `7` (left long edge incl. `IRD`/`RD`, 2.54 mm) | 2× M2 | `7.5` | Optical module with LED + photodiode windows, 1.8 V + 3.3 V LDOs | `done` |
| `hx711` | HX711 Load Cell Amp (large green board) | DIGITAL | `34.0 × 21.0` | `10` (4 MCU right + 6 load-cell left, inset between the holes) | 4× M2.5 (Ø2.8, corners) | `6.5` | HX711 SOP-16 + lead rows, S8550 AVDD transistor, SMD R/C; `socket-on-shield` default | `done` |
| `tb6612fng` | HW-648 I²C Dual Motor Shield (TB6612FNG) | I²C | `25.6 × 28.0` | `23` (2× 8-pin D1-mini headers 22.86 mm apart + 7-pad motor row `VM`…`S`) | — (held by its headers) | `7.5` | STM32F030 TSSOP-20, TB6612FNG SSOP-24 + lead rows, 3528 tantalum VM cap, I²C pull-ups | `done` |
| `hc-sr04` | HC-SR04 Ultrasonic | DIGITAL | `45.0 × 20.0` | `4` (bottom edge, 2.54 mm, 90° bent header) | 4× Ø2.0 (corners) | `4.0` | 2× Ø16 × 12 mm aluminum transducers + mesh grilles, HC-49S crystal; `mountStyle: "upright"`: stands on its 90° header in `socket-on-shield` default (PCB edge 11.14 mm above the Shield), transducers face north (`-Y`), max. height 31.14 mm | `done` |
| `joystick-2axis` | 2-Axis Joystick (KY-023) | ANALOG / DIG | `26.0 × 34.0` | `5` (bottom short edge incl. optional `SW`, 2.54 mm) | 4× M3 (Ø3.2) | `4.8` | PS2-style housing, black X/Y potentiometers (B103), `SW` push switch, mushroom thumbstick cap (Ø25 mm skirt + Ø19 mm top disc); `socket-on-shield` default | `done` |
| `ad8232` | AD8232 ECG Monitor | ANALOG / DIG | `27.94 × 35.56` | `9` (6-pin header left incl. `SDN` + `RL`/`LA`/`RA` electrode pads top) | 4× Ø3.302 (corners) | `5.0` | AD8232 LFCSP-20, 3.5 mm SMD electrode jack, heartbeat LED, 0805 caps; `socket-on-shield` default | `done` |
| `as7331` | AS7331 UV Sensor | I²C | `13.5 × 16.5` | `5` (bottom edge incl. `REA`, 2.54 mm) | 1× Ø2.0 (center) | `10.0` | AS7331 OLGA16 + UV filter window, 2× SOT-23 (LDO + `340`), pull-ups | `done` |
| `as7343` | AS7343 Spectrometer | I²C | `25.4 × 17.78` | `6` (bottom edge incl. `GPIO`/`INT`, 2.54 mm) | 4× M2.5 (corners) | `6.4` | AS7343 OLGA-20 + aperture, white 3528 LED, 2× STEMMA QT (JST-SH), 1.8 V LDO, SOT-363 level shifter, 4×0603 R-array | `done` |
| `drv2605l` | DRV2605L Haptic Driver + ERM | I²C | `17.78 × 16.51` | `5` (bottom edge incl. `IN`, 2.54 mm) | 2× M2.5 (top corners) | `7.5` | DRV2605L MSOP-10 + lead rows, 0805 R/C; `OUT-`/`OUT+` SMD motor pads (no header), ERM motor drawn beside the PCB (Workbench card only) | `done` |
| `paj7620u2` | PAJ7620U2 Gesture | I²C | `13.5 × 14.5` | `5` (left edge incl. `INT`, 2.54 mm) | 1× Ø2.0 | `10.0` | PAJ7620U2 LGA-13 with IR LED window + lens, 2× 662K LDOs (VDD/VLED), 3× 2.2 k pull-ups | `done` |
| `pn532` | PN532 NFC (V3) | I²C | `40.4 × 42.7` | `12` (4-pin I²C header top + 8-pin host header `SCK`…`RSTO` right, 2.54 mm) | 2× M3 (Ø3.2, diagonal) | `4.2` | PN532 QFN-40, 27.12 MHz crystal, mode DIP 2P, 3.3 V LDO, 2× EMC inductors; PCB loop antenna + 10 aux pads (1.27 mm) in the SVG only | `done` |
| `gy-neo6m` | GY-NEO6M GPS (GY-GPS6MV2) | UART | `25.0 × 35.0` | `4` (bottom edge, 2.54 mm) | 4× M3 (Ø3.0, corners) | `4.4` | NEO-6M shield can, u.FL jack, MS621 backup cell, 662K LDO, 24C32 EEPROM, PPS LED; ceramic patch antenna on cable drawn beside the PCB; `socket-on-shield` default | `done` |
| `hc12` | HC-12 433 MHz UART (SI4463) | UART | `13.2 × 27.4` | `5` (bottom short edge incl. optional `SET`, 2.54 mm) | — (held by its header) | `5.6` | STM8S003 TSSOP-20 + lead rows, SI4463 QFN-20, 30 MHz crystal, u.FL jack, SOT-23 LDO; ANT/GND edge pads in the SVG only, spring antenna drawn beside the PCB; `socket-on-shield` default | `done` |
| `rf433-rx` | 433 MHz Receiver (XY-MK-5V / MX-RM-5V) | DIGITAL | `30.0 × 14.0` | `4` (`VCC`, `DATA`, unwired 2nd `DATA`, `GND`; 2.54 mm, off-center, 90° bent header) | — | `5.0` | LM358 SOIC-8, SOT-23 RF oscillator, adjustable coil + tuning slug, air-core coil (`axis: "x"`); ANT pad in the SVG only; `mountStyle: "upright"`, `socket-on-shield` default | `done` |
| `rf433-tx` | 433 MHz Transmitter (FS1000A) | DIGITAL | `19.0 × 19.0` | `3` (`DATA`, `VCC`, `GND`; centered, 2.54 mm, 90° bent header) | — | `7.0` | R433A SAW resonator can, SOT-23 RF transistor, air-core tank coil; ANT pad in the SVG only; `mountStyle: "upright"`, `socket-on-shield` default | `done` |
| `ld2410c` | HLK-LD2410C 24 GHz Radar | UART | `22.0 × 16.0` | `5` (top edge `TX`…`VCC` incl. optional `OUT`, 2.54 mm, Ø0.9 holes, no header fitted ex works) | — | `8.0` | Antenna side up: radar SoC QFN-32, ambient light sensor (1206), SOD-123, 0603 cap; patch antennas + feeds in the SVG only (MCU/LDO/BLE on the rear face the Shield); `socket-on-shield` default | `done` |
| `ld2450` | HLK-LD2450 24 GHz Multi-Target Radar | UART | `44.0 × 15.0` | `8` (rear 2×4 SMD header at **2.0 mm** pitch: `5V`/`RX`, `3V3`/`TX`, `PA9`/`DP`, `GND`/`DM`; 4 NC) | — (2 open M2 edge notches, SVG only) | `4.4` | Antenna side up: 45°-rotated radar SoC (`cylinder` with `sides: 4`), SOT-23 regulator; 2 TX + 4 RX patches in the SVG; rear ZH1.5 socket not modeled; `socket-on-shield` default on the 2.0 mm header family (`headerPitchMm: 2.0`, `#117`): Würth 62000821821 2×4 socket `4.3 mm` + the SMD header insulator `2.0 mm` (Hi-Link manual) → PCB at `6.3 mm`, `maxHeightMm` `9.0`; Shield pads `Ø1.50 mm` / `Ø0.90 mm` drill (`0.50 mm` copper gap, `#118`) | `done` |
| `mq2` | MQ-2 Smoke & Gas (Flying-Fish / FC-22 carrier) | ANALOG | `20.0 × 32.0` | `4` (bottom short edge `VCC`, `GND`, optional `DO`, `AO`; 2.54 mm) | 4× Ø3.0 (corners) | `5.4` | Sensor side up: bakelite base Ø19.5, crimped shoulder, stainless double-mesh cap Ø16.8 + dome (14 mm); 6 sensor legs under the base (not header pins); LM393, `DO` trimpot and LEDs on the rear (not modeled); `socket-on-shield` default | `done` |
| `mq3` | MQ-3 Ethanol / Alcohol | ANALOG | `20.0 × 32.0` | `4` (same carrier as `mq2`) | 4× Ø3.0 (corners) | `5.4` | Same carrier and sensor bodies as `mq2` (shared spec, labels only) | `done` |
| `mq7` | MQ-7 Carbon Monoxide | ANALOG | `20.0 × 32.0` | `4` (same carrier as `mq2`) | 4× Ø3.0 (corners) | `5.4` | Same carrier and sensor bodies as `mq2` (shared spec, labels only) | `done` |
| `mq135` | MQ-135 Air Quality | ANALOG | `20.0 × 32.0` | `4` (same carrier as `mq2`) | 4× Ø3.0 (corners) | `5.4` | Same carrier and sensor bodies as `mq2` (shared spec, labels only) | `done` |
| `ky039` | KY-039 Heartbeat (classic 37-in-1 board) | ANALOG | `20.0 × 15.0` | `3` (left short edge `SIG`, `5V`, `GND`; 2.54 mm) | 2× M2 (Ø2.0, right end) | `7.5` | 5 mm IR LED + 5 mm phototransistor (modeled upright), 330R / 10k 0805 resistors; `socket-on-shield` default | `done` |
| `ir-rx` | IR Receiver 940 nm (KY-022) | INTERRUPT | `15.0 × 18.5` | `3` (bottom short edge `GND`, `VCC`, `OUT`; 2.54 mm, 90° header) | 2× M2 (Ø2.0, top corners) | `7.0` | Upright VS1838B + lens dome facing the top edge, SMD indicator LED + 1k resistor; IR window (`enclosureFeatures`) over the receiver; `socket-on-shield` default | `done` |
| `ir-tx` | IR Transmitter 940 nm (KY-005) | PWM / DIG | `15.0 × 18.5` | `3` (bottom short edge `DAT`, `VCC`, `GND`; 2.54 mm, 90° header) | 2× M2 (Ø2.0) | `5.0` | 5 mm IR LED lying and bent over the top edge (overhangs the PCB by ~9.4 mm) with bent legs; LED, spare and unpopulated series-resistor pads in the SVG only; `socket-on-shield` default | `done` |
| `buzzer-passive` | Passive Buzzer (KY-006) | PWM | `15.0 × 18.5` | `3` (`SIG`, unconnected middle pin, `GND`; 2.54 mm, 90° header) | 2× M2 (Ø2.0, top corners) | `7.5` | 12 × 8.5 mm passive transducer + sound hole; `socket-on-shield` default | `done` |
| `potentiometer` | Potentiometer 10 kΩ (bare WH148 16 mm, B10K) | ANALOG | `14.8 × 20.8` (pertinax carrier) | `3` (straight solder lugs `GND`, `SIG`, `VCC`; 5.0 mm pitch modeled on 5.08 mm) | — (panel nut) | `7.0` | Steel front housing Ø16.4, M7 bushing + hex nut, knurled slotted 6 mm shaft (L15), lateral anti-rotation tab, cream rear cover via negative `zUm`; `mountStyle: "upright"` + `uprightLeads: "straight"` (stands on its lugs in the carrier mid-plane, carrier edge on the 8.5 mm socket, shaft faces north), `socket-on-shield` default, max. height 29.3 mm | `done` |

> **Field check pending:** `vl53l1x`, `max30102` and `hx711` dimensions/hole positions (and the `GND`…`VCC` header order of `max30102` and `hx711`) come from vendor listings that disagree with each other (`hx711`: 4 corner holes Ø2.8 mm per listing; exact hole and header inset positions estimated). Verify with calipers on the classroom hardware and adjust `physicalMm` + `module.svg` if needed. The `vl53l1x` header order is settled by photos of the same breakout family: the labels are printed on the rear, so the order is mirrored on the sensor side.
> Batch 3 estimates (same field check): `tb6612fng` (board height 28 mm vs. 34.2 mm, 7-pad motor row incl. `S`), `hc-sr04` (corner holes from a single caliper report, 26 mm transducer spacing and header row position estimated), `joystick-2axis` (20 × 27 mm hole pattern / Ø3.2 and thumbstick mechanism heights estimated; the KY-023 ships with a right-angle header, so Socket mode needs a straight header) and `as7331` (no public drawing found: outline, hole and header position derived from the previous card proportions). `ad8232` follows the SparkFun SEN-12650 Eagle layout (rotated 90° so the header sits left); clones may deviate.
> Batch 4 sources & estimates: `as7343` (Adafruit #6477) and `drv2605l` (original Adafruit 2305 layout, matches the common clones) come from the vendor Eagle files and are exact for those boards; the current Adafruit STEMMA QT `drv2605l` (`25.4 × 17.78`, 4 holes, THT motor pads) differs. `pn532` follows two independent KiCad footprints of the Elechouse V3 (agree within 0.06 mm); hole Ø3.2 and the DIP/crystal/LDO positions are estimated. `paj7620u2` uses a community KiCad outline (`13.5 × 14.5`; listings range from `10 × 15` to `20 × 20`); the hole has no source. `gy-neo6m` listings range from `23 × 30` to `27 × 36.7` (modeled `25 × 35`, header centered); backup cell and EEPROM types are estimated.
> Batch 5 sources & estimates: `ld2410c` and `ld2450` follow the Hi-Link manuals (outline, pin table, hole Ø0.9 / header dimensions), cross-checked with community KiCad footprints; PCB thickness (1.6 mm) is not stated, the `ld2450` header row offset is read from one dimension (4.96 mm) and its edge-notch positions are estimated. The LD2450 has no 2.54 mm header at all (rear 2×4 SMD at 2.0 mm + ZH1.5 socket), so socket mode needs a 2.0 mm socket; the header side of the card moved from bottom to left. Since `#117` the Shield 3D view uses 2.0 mm parts for it (`headerPitchMm: 2.0`): the Würth 62000821821 socket (4.3 mm high, 2.0 mm per position) and the SMD header from the Hi-Link manual (insulator 2.0 mm, mating end 4.0 mm, pin 0.5 mm square); the module height (PCB bottom 6.3 mm) is not yet measured on a real board. `hc12` follows an open STEP model (13.2 × 27.4 mm, no shield can; the datasheet gives 27.8 × 14.4 max) and 7 KiCad footprints (header 0.87–1.32 mm from the edge, modeled 1.0 mm). `rf433-rx` / `rf433-tx` follow one KiCad footprint each plus vendor listings: the RX header offset and pin order (`GND`…`VCC` from the left, pin 1 = `VCC`), the TX outline (19 × 19 vs. 20 × 19 mm), the SAW can size, the coil heights and the ANT pad positions are estimates; both are modeled upright because they usually ship with pre-soldered 90° headers.
> Batch 6 sources & estimates: the four MQ boards share one Flying-Fish / FC-22 carrier (`20 × 32` per two open STEP models of the Mimo-Mir MQ135 KiCad library; an open Flying-Fish KiCad footprint gives `20 × 32.5` with 4 × Ø3.0 corner holes 2.5 mm and the header 2.2 mm from the edges, which is modeled; the Mimo-Mir footprint has Ø3.5 holes at `±7.62 / ±12.7`). Both footprints agree on the header order `VCC`, `GND`, `DO`, `AO` (seen from the sensor side; boards printing `AO DO GND VCC` show the same order from the rear). Sensor offset (4 mm away from the header) and size (base Ø19.5 × 5 mm, mesh cap Ø16.8, 14 mm total) come from the footprints, the STEP radii and the Universal-Solder MQ-2 datasheet (cap Ø19–20 mm, 23–24 mm incl. pins). LM393, the `DO` threshold trimpot (4.5–5.6 mm tall), LEDs and passives sit on the rear and face the Shield in socket mode: set the trimpot **before** plugging the module in; direct solder (2.54 mm spacer) would collide with these rear parts; the inspector still offers it. Some boards ship with a 90° header (socket mode then needs a straight header). Other MQ form factors (Waveshare `40 × 21` with 2 × Ø2.0, Joy-IT MQ2 v2 `41 × 25` with a PicoBlade socket) are not modeled. `ky039` follows a vendor listing (`20 × 15`, header order `S`, `+`, `-` from the top with the connector on the left); the header edge offset (2.0 mm), the 2 M2 holes (10 mm apart per one listing), the 5 mm LED / phototransistor size and their upright pose (shipped folded down, bent up to face each other) are estimates. KY boards usually ship with a 90° header (socket mode needs a straight one). The current Joy-IT SEN-KY039HS is a different, round board on a 3-wire lead (`cable-breakout` territory) and is not modeled.
> `joystick-2axis` 3D correction (batch 6, from a product photo of the KY-023): the thumbstick is a mushroom cap (Ø25 mm skirt sitting 0.5 mm above the gimbal housing, stepped dome, neck, Ø19 mm top disc; top still at 25 mm above the PCB), the potentiometers are black (B103), and an `SW` push switch body was added beside the housing (position estimated). Pads, holes and SVG are unchanged.
> Batch 7 sources & estimates: `ir-rx` (KY-022), `ir-tx` (KY-005) and `buzzer-passive` (KY-006) follow the classic 37-in-1 kit boards: outline `15 × 18.5` mm, header row, hole and part positions from the Elegoo Fritzing parts (and the fritzing-parts core `ky_006_1`), pin order confirmed by the Joy-IT pinout graphics (KY-022 `−`, `+V`, `S` from the left, so `OUT` moved from the left to the right end of the card; KY-005 `S`, `+V`, `−`; KY-006 `S`, unconnected middle pin, `−`). Estimates: hole diameter (Ø2.0, Fritzing outlines measure Ø2.3–2.45), the KY-005 hole positions (Fritzing and Joy-IT disagree), the VS1838B lead height (body `5.8 × 3.1 × 7.0` per an open STEP model) and lens-dome height, the KY-005 LED length and the buzzer height (listings give 8–11.5 mm in total). The KY-005 LED ships lying and bent over the top edge, so its 3D body overhangs the module PCB to the north; its middle pin is unconnected on many boards (the card keeps `VCC`). All three ship with a 90° header (socket mode needs a straight one). `potentiometer` is the bare WH148 16 mm B10K pot (no breakout PCB): its brown pertinax track board (14.8 mm wide, reaching 12.6 mm from the shaft axis per a measured open OpenSCAD model) is the carrier, its three straight solder lugs (5.0 mm pitch per KiCad WH148 footprints, modeled on 5.08 mm) are the header (lug 1 = `GND`, lug 3 = `VCC`, so turning clockwise raises the wiper voltage), and it stands upright like in a breadboard (`mountStyle: "upright"`, shaft faces north). The cream rear cover behind the carrier is modeled with a negative `zUm`, a documented exception to the "no rear parts" rule because it is half of the can. The lug row (10.1 mm from the axis) is an estimate; nut and anti-rotation tab now follow the datasheet (see the `potentiometer` correction below). The `ir-rx` IR window (`enclosureFeatures`) now sits over the receiver at the module top (17.1 mm in socket mode). `soil-moisture` (capacitive v1.2 probe, ~`98 × 23` mm, PH2.0-3P cable) is a cable-only module and moved to section 4.
> `potentiometer` datasheet correction (KLS WH148-1A-2 drawing, cross-checked with the Alpha RV16A01F spec and the Eagle `P1_P` package of the K-Comp V2 board; both agree within 0.1 mm): the mounting face sits 3.8 mm in front of the lug row (was 3.2 mm), the body is 9.2 mm deep (rear cover 4.6 mm behind the carrier), the M7 × 0.75 bushing is 6.2 mm long, the shaft is the L15 variant (15 mm from the mounting face, 18-tooth knurl), the anti-rotation tab sits beside the bushing at 9 o'clock seen from the front (7.8 mm from the axis; was at 12 o'clock), and an AF 10 × 2.0 mm nut is fitted. The axis height (12.6 mm above the PCB, datasheet 12.5) and the Ø16.4 can still need a caliper check. **K-Comp V2 onboard pot:** `src/boards/kcomp-v2/board.json` carries the same bodies, transformed 1:1 from this module onto the `P1_P` pads (x 51.515 / 56.515 / 61.515 mm, pad row y 93.73 mm, shaft to the south edge); `shield-3d.test.ts` keeps both in sync.

---

## 3. Pending — Shield-Mountable Breakout PCBs (`2`)

Suggested rollout order by classroom frequency (high-use I²C/sensor breakouts first):

### Wave A — High-Use Classroom Sensors & Actuators
All Wave A modules are done (`tb6612fng`, `hc-sr04`, `joystick-2axis`, see the Completed table).

### Wave B — Specialized I²C / Optical / RF / UART Breakouts
| Module ID | Name | Bus | Elec. Pins | Notes | Status |
| :--- | :--- | :--- | :---: | :--- | :---: |
| `ch9329` | CH9329 USB HID | UART | 4 | Compact UART-to-USB-A dongle/breakout | `todo` |
| `tft-gc9a01` | 1.28" Round TFT Display | SPI (still modeled as I²C, `#125`) | 7 | Round LCD glass on square/octagonal carrier PCB | `todo` |

### Wave C — Gas, Analog & Simple Sensor Breakouts
All Wave C modules are done. The `ds18b20` is a waterproof probe on a cable and moved to section 4.

---

## 4. Onboard-Slot, Cable-Only & Discrete-Equivalent Modules (`14`)

These modules do **not** require a dedicated breakout PCB socket on the Shield (they either plug into the baseboard's wireless slot, connect via cable/header only, or are replaced directly by standard discrete THT components):

| Module ID | Name | Category | Shield Handling |
| :--- | :--- | :--- | :--- |
| `hc05` | HC-05 Bluetooth | Onboard Wireless Slot | Plugs into baseboard wireless slot (`onboardWirelessSlot`), so never on the Shield |
| `esp8266` | ESP-8266 (ESP-01) | Onboard Wireless Slot | Plugs into baseboard wireless slot (`onboardWirelessSlot`), so never on the Shield |
| `led-single` | LED (5 mm, bare) | Discrete Equivalent | `cable-breakout` for an LED off the board; on the Shield itself it is a part of the circuit (`LED_D5mm` + `R_Axial_RM10.16`) |
| `push-button` | Push-Button (Tactile) | Discrete Equivalent | `cable-breakout` for a button off the board; on the Shield itself it is a part of the circuit (`SW_Tactile_6x6mm`) |
| `ds18b20` | DS18B20 Temperature | Cable Sensor Probe | `cable-breakout` (waterproof probe on a 3-wire cable) |
| `cardkb` | QWERTY CardKB | Cable Keyboard | `cable-breakout` (4-pin Grove cable) |
| `sg90-180` | Servo SG90 (180°) | Cable Actuator | `cable-breakout` (3-pin 2.54 mm servo header on Shield) |
| `sg90-360` | Servo SG90 (360°) | Cable Actuator | `cable-breakout` (3-pin 2.54 mm servo header on Shield) |
| `hcsr04-sg90` | HC-SR04 + SG90 Radar | Cable Assembly | `cable-breakout` (off-board mechanical assembly) |
| `dc-motor` | DC Motor / Wheel | Driver Only | Connects to motor driver terminals (0 MCU pins) |
| `vib-motor` | Vibration Motor | Cable Actuator | `cable-breakout` (coin motor on flying leads) |
| `as608` | AS608 Fingerprint | Cable Optical Module | `cable-breakout` (JST cable optical head) |
| `sps30` | SPS-30 Particulate | Cable Sensor Box | `cable-breakout` (large fan-equipped enclosure, JST-ZHR-5 cable) |
| `soil-moisture` | Soil Moisture (Cap. v1.2) | Cable Sensor Probe | `cable-breakout` (`shieldBridge.defaultMode`; ~98 × 23 mm probe stays in the plant pot, PH2.0-3P cable to a 3-pin Shield header in the connector order `GND`, `VCC`, `AOUT`) |

> **Height of the servos:** `sg90-180` has `maxHeightMm` 29 without a source, most likely the height of the servo itself, and `sg90-360` has none. Both are on a cable only, so no check and no view of the Shield reads it (`#175`).
