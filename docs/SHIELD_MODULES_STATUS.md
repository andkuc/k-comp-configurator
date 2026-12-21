# Shield PCB — Physical 2D/3D Module Model Status

Central tracking list for bringing all 50 external catalog modules (`catalog/modules/<id>/`) to exact physical 2D Shield footprints, scale-accurate `module.svg` artwork, and realistic lightweight Three.js 3D models.

> **Progress:** **20 / 50** modules fully modeled (`bmi160`, `bmp280`, `aht10`, `oled-ssd1306`, `ina219`, `gy302`, `vl53l1x`, `tcs34725`, `max30102`, `hx711`, `tb6612fng`, `hc-sr04`, `joystick-2axis`, `ad8232`, `as7331`, `as7343`, `drv2605l`, `paj7620u2`, `pn532`, `gy-neo6m`) · **19** Shield-mountable breakout PCBs pending · **11** onboard-slot, cable-only, or discrete-equivalent modules (lower priority / no PCB socket needed).  
> **Step-by-Step Playbook:** See [`docs/howto/model-shield-module-3d.md`](./howto/model-shield-module-3d.md) for the complete 5–10 min workflow, SVG↔3D coordinate formulas, copy-paste JSON template, and automated test registration.

---

## 1. Golden Physical Modeling Standard

Every module marked **Done** satisfies all of the following criteria (automatically verified by `src/__tests__/integrity.test.ts` and `src/__tests__/shield-3d.test.ts`):

1. **Exact Uniform Scale (`module.svg`):**
   - Pick one uniform scale `scalePxPerMm` identical in X and Y (e.g., `10.0 px/mm` for compact ~10–18 mm breakouts; `7.5–8.0 px/mm` for ~18–21 mm breakouts; `5.4–6.5 px/mm` for ~22–34 mm breakouts). Keep the existing `viewBox` and header side of the Workbench card and pick `S` so the real PCB fits inside it.
   - Center the PCB outline around `(cx, cy)` with exact width `widthMm × scale` and height `heightMm × scale`.
   - Inkscape-safe: zero `<filter>` elements, zero `"Arduino"` / `"SPI"` text, clean copper pads and mounting-hole rings at exact physical positions.
2. **Zero-Drift `svgCropRect` + `pinAnchors` (`module.json`):**
   - `shieldBridge.physicalMm.svgCropRect` matches `{ x: cx - w/2, y: cy - h/2, w: widthMm * scale, h: heightMm * scale }`, keeping `(crop.w / crop.h)` equal to `(widthMm / heightMm)` within `0.01`.
   - Every electrical pin in `pinAnchors[id]` matches `(cx + xMm * scale, cy + yMm * scale)` within `0.15 px` so 3D through-hole pins pierce the exact center of the SVG copper pads.
3. **Complete Physical Geometry (`shieldBridge.physicalMm`):**
   - `widthMm`, `heightMm`, `thicknessMm` (typically `1.6`), `standoffHeightMm` (typically `8.5` for female socket; `solder-on-shield` automatically lowers to `2.54 mm`), `pcbColorHex`.
   - `pins[]`: **all** physical PCB header holes (including non-wired `NC` / `3V3` / `CSB` / `SDO` pins so footprints and 3D pin rows match the real hardware 1:1).
   - `mountingHoles[]`: exact hole coordinates and diameters (`M2`, `M2.5`, `M3`), extruded cleanly through the 3D PCB mesh.
   - `topBodies3d[]`: lightweight primitive boxes/cylinders (sensor cans, OLED bezels, screw terminals, ICs, SMD caps) positioned in exact local mm coordinates (`xMm`, `yMm`, `wMm`, `dMm`, `hMm`).

---

## 2. Completed Modules (`20 / 50`)

| Module ID | Name | Bus | PCB Size (mm) | Physical Pins | Mounting Holes | Scale (`px/mm`) | 3D Details | Status |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :--- | :---: |
| `bmi160` | GY-BMI160 (6-Axis IMU) | I²C | `13.2 × 18.0` | `12` (7R + 5L, 10.16 mm row pitch) | 2× M2 | `10.0` | BMI160 LGA-14 IC, 662K LDO, SMD caps | `done` |
| `bmp280` | BMP280 (Barometer) | I²C | `11.5 × 15.2` | `6` (right edge, 2.54 mm) | 2× M2.5 | `10.0` | Silver metal sensor can, 662K LDO, SMD caps | `done` |
| `aht10` | AHT10 (Temp & Humidity) | I²C | `10.5 × 15.2` | `4` (bottom edge, 2.54 mm) | 1× M3 | `10.0` | White AHT10 sensor housing, 662K LDO, SMD caps | `done` |
| `oled-ssd1306` | OLED SSD1306 128×64 | I²C | `27.3 × 27.8` | `4` (top edge, 2.54 mm) | 4× M2 | `5.4` | 4-sided raised OLED bezel (SVG artwork visible), copper FPC ribbon | `done` |
| `ina219` | INA219 Power Monitor | I²C | `25.4 × 22.3` | `6` (bottom edge, 2.54 mm) | 4× M2.5 | `6.4` | Green 2P 5.08 mm screw terminal + screws, R100 shunt, SOIC-8 IC | `done` |
| `gy302` | GY-302 (BH1750 Lux) | I²C | `18.5 × 13.9` | `5` (left short edge, 2.54 mm) | 2× M3 | `8.0` | BH1750 WSOF6 between the holes, 662K LDO, pull-ups, SMD caps | `done` |
| `vl53l1x` | VL53L1X (TOF0400C) | I²C | `20.5 × 13.0` | `6` (bottom edge incl. `XSHUT`, 2.54 mm) | 2× M2 | `8.0` | VL53L1X package + emitter/receiver windows, LDO, pull-ups, SMD caps | `done` |
| `tcs34725` | TCS34725 RGB Color | I²C | `20.5 × 20.5` | `7` (bottom edge incl. `3V3`, 2.54 mm) | 2× M2.5 | `8.0` | White 3528 LED + phosphor, RGBC DFN sensor, 3.3 V LDO, 2× SOT-23 FETs | `done` |
| `max30102` | MAX30102 Pulse Oximeter | I²C | `15.7 × 20.8` | `7` (left long edge incl. `IRD`/`RD`, 2.54 mm) | 2× M2 | `7.5` | Optical module with LED + photodiode windows, 1.8 V + 3.3 V LDOs | `done` |
| `hx711` | HX711 Load Cell Amp (large green board) | DIGITAL | `34.0 × 21.0` | `10` (4 MCU right + 6 load-cell left, inset between the holes) | 4× M2.5 (Ø2.8, corners) | `6.5` | HX711 SOP-16 + lead rows, S8550 AVDD transistor, SMD R/C; `socket-on-shield` default | `done` |
| `tb6612fng` | HW-648 I²C Dual Motor Shield (TB6612FNG) | I²C | `25.6 × 28.0` | `23` (2× 8-pin D1-mini headers 22.86 mm apart + 7-pad motor row `VM`…`S`) | — (held by its headers) | `7.5` | STM32F030 TSSOP-20, TB6612FNG SSOP-24 + lead rows, 3528 tantalum VM cap, I²C pull-ups | `done` |
| `hc-sr04` | HC-SR04 Ultrasonic | DIGITAL | `45.0 × 20.0` | `4` (bottom edge, 2.54 mm, 90° bent header) | 4× Ø2.0 (corners) | `4.0` | 2× Ø16 × 12 mm aluminum transducers + mesh grilles, HC-49S crystal; `mountStyle: "upright"`: stands on its 90° header in `socket-on-shield` default, transducers face north (`-Y`), max. height 28.5 mm | `done` |
| `joystick-2axis` | 2-Axis Joystick (KY-023) | ANALOG / DIG | `26.0 × 34.0` | `5` (bottom short edge incl. optional `SW`, 2.54 mm) | 4× M3 (Ø3.2) | `4.8` | PS2-style housing, X/Y potentiometers, gimbal dome, shaft, Ø20 mm thumb cap; `socket-on-shield` default | `done` |
| `ad8232` | AD8232 ECG Monitor | ANALOG / DIG | `27.94 × 35.56` | `9` (6-pin header left incl. `SDN` + `RL`/`LA`/`RA` electrode pads top) | 4× Ø3.302 (corners) | `5.0` | AD8232 LFCSP-20, 3.5 mm SMD electrode jack, heartbeat LED, 0805 caps; `socket-on-shield` default | `done` |
| `as7331` | AS7331 UV Sensor | I²C | `13.5 × 16.5` | `5` (bottom edge incl. `REA`, 2.54 mm) | 1× Ø2.0 (center) | `10.0` | AS7331 OLGA16 + UV filter window, 2× SOT-23 (LDO + `340`), pull-ups | `done` |
| `as7343` | AS7343 Spectrometer | I²C | `25.4 × 17.78` | `6` (bottom edge incl. `GPIO`/`INT`, 2.54 mm) | 4× M2.5 (corners) | `6.4` | AS7343 OLGA-20 + aperture, white 3528 LED, 2× STEMMA QT (JST-SH), 1.8 V LDO, SOT-363 level shifter, 4×0603 R-array | `done` |
| `drv2605l` | DRV2605L Haptic Driver + ERM | I²C | `17.78 × 16.51` | `5` (bottom edge incl. `IN`, 2.54 mm) | 2× M2.5 (top corners) | `7.5` | DRV2605L MSOP-10 + lead rows, 0805 R/C; `OUT-`/`OUT+` SMD motor pads (no header), ERM motor drawn beside the PCB (Workbench card only) | `done` |
| `paj7620u2` | PAJ7620U2 Gesture | I²C | `13.5 × 14.5` | `5` (left edge incl. `INT`, 2.54 mm) | 1× Ø2.0 | `10.0` | PAJ7620U2 LGA-13 with IR LED window + lens, 2× 662K LDOs (VDD/VLED), 3× 2.2 k pull-ups | `done` |
| `pn532` | PN532 NFC (V3) | I²C | `40.4 × 42.7` | `12` (4-pin I²C header top + 8-pin host header `SCK`…`RSTO` right, 2.54 mm) | 2× M3 (Ø3.2, diagonal) | `4.2` | PN532 QFN-40, 27.12 MHz crystal, mode DIP 2P, 3.3 V LDO, 2× EMC inductors; PCB loop antenna + 10 aux pads (1.27 mm) in the SVG only | `done` |
| `gy-neo6m` | GY-NEO6M GPS (GY-GPS6MV2) | UART | `25.0 × 35.0` | `4` (bottom edge, 2.54 mm) | 4× M3 (Ø3.0, corners) | `4.4` | NEO-6M shield can, u.FL jack, MS621 backup cell, 662K LDO, 24C32 EEPROM, PPS LED; ceramic patch antenna on cable drawn beside the PCB; `socket-on-shield` default | `done` |

> **Field check pending:** `vl53l1x`, `max30102` and `hx711` dimensions/hole positions (and the `XSHUT`/`INT` and `GND`…`VCC` header order) come from vendor listings that disagree with each other (`hx711`: 4 corner holes Ø2.8 mm per listing; exact hole and header inset positions estimated). Verify with calipers on the classroom hardware and adjust `physicalMm` + `module.svg` if needed.
> Batch 3 estimates (same field check): `tb6612fng` (board height 28 mm vs. 34.2 mm, 7-pad motor row incl. `S`), `hc-sr04` (corner holes from a single caliper report, 26 mm transducer spacing and header row position estimated), `joystick-2axis` (20 × 27 mm hole pattern / Ø3.2 and thumbstick mechanism heights estimated; the KY-023 ships with a right-angle header, so Socket mode needs a straight header) and `as7331` (no public drawing found: outline, hole and header position derived from the previous card proportions). `ad8232` follows the SparkFun SEN-12650 Eagle layout (rotated 90° so the header sits left); clones may deviate.
> Batch 4 sources & estimates: `as7343` (Adafruit #6477) and `drv2605l` (original Adafruit 2305 layout, matches the common clones) come from the vendor Eagle files and are exact for those boards; the current Adafruit STEMMA QT `drv2605l` (`25.4 × 17.78`, 4 holes, THT motor pads) differs. `pn532` follows two independent KiCad footprints of the Elechouse V3 (agree within 0.06 mm); hole Ø3.2 and the DIP/crystal/LDO positions are estimated. `paj7620u2` uses a community KiCad outline (`13.5 × 14.5`; listings range from `10 × 15` to `20 × 20`); the hole has no source. `gy-neo6m` listings range from `23 × 30` to `27 × 36.7` (modeled `25 × 35`, header centered); backup cell and EEPROM types are estimated.

---

## 3. Pending — Shield-Mountable Breakout PCBs (`19`)

Suggested rollout order by classroom frequency (high-use I²C/sensor breakouts first):

### Wave A — High-Use Classroom Sensors & Actuators
All Wave A modules are done (`tb6612fng`, `hc-sr04`, `joystick-2axis`, see the Completed table).

### Wave B — Specialized I²C / Optical / RF / UART Breakouts
| Module ID | Name | Bus | Elec. Pins | Notes | Status |
| :--- | :--- | :--- | :---: | :--- | :---: |
| `hc12` | HC-12 433 MHz UART | UART | 5 | Compact RF module with spring antenna / u.FL | `todo` |
| `rf433-rx` | 433 MHz Receiver | DIGITAL | 3 | Green superregenerative RX board (`30 × 14 mm`) | `todo` |
| `rf433-tx` | 433 MHz Transmitter | DIGITAL | 3 | Square green TX board (`19 × 19 mm`) with SAW resonator | `todo` |
| `ld2410c` | HLK-LD2410C Radar | UART | 5 | `16 × 22 mm` 24 GHz mmWave patch-antenna PCB | `todo` |
| `ld2450` | HLK-LD2450 Radar | UART | 4 | `15 × 44 mm` 24 GHz multi-target radar PCB | `todo` |
| `ch9329` | CH9329 USB HID | UART | 4 | Compact UART-to-USB-A dongle/breakout | `todo` |
| `cardkb` | QWERTY CardKB | I²C | 4 | Mini keyboard module (`88 × 54 mm`, typically cable-mounted) | `todo` |
| `tft-gc9a01` | 1.28" Round TFT Display | I²C | 4 | Round LCD glass on square/octagonal carrier PCB | `todo` |

### Wave C — Gas, Analog & Simple Sensor Breakouts
| Module ID | Name | Bus | Elec. Pins | Notes | Status |
| :--- | :--- | :--- | :---: | :--- | :---: |
| `mq2` | MQ-2 Smoke & Gas | ANALOG | 4 | `32 × 20 mm` PCB + Ø16.8 mm stainless mesh gas cylinder + trimpot | `todo` |
| `mq3` | MQ-3 Ethanol / Alcohol | ANALOG | 4 | Same MQ carrier form factor as `mq2` | `todo` |
| `mq7` | MQ-7 Carbon Monoxide | ANALOG | 4 | Same MQ carrier form factor as `mq2` | `todo` |
| `mq135` | MQ-135 Air Quality | ANALOG | 4 | Same MQ carrier form factor as `mq2` | `todo` |
| `ky039` | KY-039 Heartbeat | ANALOG | 3 | `18.5 × 15 mm` 3-pin KY-series sensor PCB | `todo` |
| `ir-rx` | IR Receiver 940 nm | INTERRUPT | 3 | `11 × 18 mm` breakout with VS1838B shielded dome | `todo` |
| `ir-tx` | IR Transmitter 940 nm | PWM / DIG | 3 | 3-pin breakout with 5 mm IR LED | `todo` |
| `buzzer-passive` | Passive Buzzer (Piezo) | PWM | 2 | `14 × 18 mm` breakout with Ø12 mm piezo cylinder | `todo` |
| `potentiometer` | Potentiometer (10 kΩ) | ANALOG | 3 | `14 × 22 mm` breakout with rotary shaft | `todo` |
| `soil-moisture` | Soil Moisture (Cap.) | ANALOG | 3 | Long capacitive probe PCB (`98 × 23 mm`, cable-breakout recommended) | `todo` |
| `ds18b20` | DS18B20 Temperature | 1-WIRE | 3 | TO-92 / waterproof probe (`cable-breakout` default) | `todo` |

---

## 4. Onboard-Slot, Cable-Only & Discrete-Equivalent Modules (`11`)

These modules do **not** require a dedicated breakout PCB socket on the Shield (they either plug into the baseboard's wireless slot, connect via cable/header only, or are replaced directly by standard discrete THT components):

| Module ID | Name | Category | Shield Handling |
| :--- | :--- | :--- | :--- |
| `hc05` | HC-05 Bluetooth | Onboard Wireless Slot | Plugs into baseboard wireless slot (`onboardWirelessSlot`) |
| `esp8266` | ESP-8266 (ESP-01) | Onboard Wireless Slot | Plugs into baseboard wireless slot (`onboardWirelessSlot`) |
| `led-single` | LED (5 mm + 220 Ω) | Discrete Equivalent | `replace-with-discrete` (`LED_D5mm` + `R_Axial_RM10.16`) |
| `push-button` | Push-Button (Tactile) | Discrete Equivalent | `replace-with-discrete` (`SW_Tactile_6mm`) |
| `sg90-180` | Servo SG90 (180°) | Cable Actuator | `cable-breakout` (3-pin 2.54 mm servo header on Shield) |
| `sg90-360` | Servo SG90 (360°) | Cable Actuator | `cable-breakout` (3-pin 2.54 mm servo header on Shield) |
| `hcsr04-sg90` | HC-SR04 + SG90 Radar | Cable Assembly | `cable-breakout` (off-board mechanical assembly) |
| `dc-motor` | DC Motor / Wheel | Driver Only | Connects to motor driver terminals (0 MCU pins) |
| `vib-motor` | Vibration Motor | Cable Actuator | `cable-breakout` (coin motor on flying leads) |
| `as608` | AS608 Fingerprint | Cable Optical Module | `cable-breakout` (JST cable optical head) |
| `sps30` | SPS-30 Particulate | Cable Sensor Box | `cable-breakout` (large fan-equipped enclosure, JST-ZHR-5 cable) |
