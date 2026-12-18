# `k-comp-next` Handoff Spec — Step 2 (`#45`): Parameterized `codeTemplates`, CI-Compiled `example` & Structured Docs

> **Target Repositories:** `andkuc/k-comp-next` (producer, release target e.g. `v2.0.0-rc5`) → `andkuc/k-comp-configurator` (consumer, Step 2 `#45` in `docs/BACKLOG.md` & `docs/ARCHITECTURE_TARGET.md`)  
> **Schema Contracts (Canonical SSOT):**
> - `docs/schemas/kcomp-driver-pack-v3.schema.json` (`kcomp-driver-pack/3`)
> - `docs/schemas/kcomp-driver-pack-l10n-v3.schema.json` (`kcomp-driver-pack-l10n/3`)
> - `docs/schemas/kcomp-meta-v3.schema.json` (`kcomp-meta/3`)
>
> **Pre-1.0 Clean-Break Rule:** Keep schemas canonical and free of legacy compatibility shims. Formal backwards-compatibility guarantees begin at `v1.0.0`.

---

## 1. Why This Change Is Needed

In `kcomp-avr-v2@v2.0.0-rc4`, two separate concerns were mixed together, preventing the configurator from retiring its duplicate code tables and HTML regex scraper:

1. **`codeTemplates` vs. Standalone Examples:**
   - Currently, `pack-core.json` stores **unparameterized demo sketches** inside `driver.codeTemplates.default` (hardcoded pin numbers like `6`, `7`, `12`, `A3`; blocking `delay(100..10000)` calls in `loop()`; `Serial.println(...)` output; demo `helpers`; missing `while (1);` init failure guards; missing per-component variants for `mq2`/`mq3`/`mq7`/`mq135`, `sg90-180`/`sg90-360`/`hcsr04-sg90`, and dual `tb6612fng`).
   - Meanwhile, the configurator's sketch generator (`src/core/codegen/hardware-emitter.ts`) still reads parameterized init templates from `components.json.code` (34 duplicate blocks) and `src/boards/kcomp-v2/pinmap.ts` (8 onboard blocks).
2. **HTML Regex Scraping (`src/core/doc-sections.ts`):**
   - Currently, `pack-l10n.{en,de,sq}.json` exports monolithic `guideHtml` strings originally built for printable PDFs.
   - The configurator has to regex-split `<h3>` headings, strip static `.kcomp-signal-flow` SVGs, discard duplicate `Function Reference` tables, and regex-decode `<pre><code>` blocks to recover the example sketch.

### Scope & Explicit Non-Goals

- **DO:** Split `codeTemplates` (parameterized configurator init templates) cleanly from `example` (CI-compiled minimal standalone sketch) in `pack-core.json`.
- **DO:** Export structured documentation fields in `pack-l10n.{en,de,sq}.json` so the configurator can delete `src/core/doc-sections.ts` HTML regex scraping completely.
- **DO NOT REMOVE PDFs:** Keep the existing standalone Markdown → HTML → PDF pipeline and `docRef: { slug, pdfPath }` intact in `k-comp-next` during this transition while students still use standalone `k-comp-next`.

---

## 2. Part A — `pack-core.json` (`kcomp-driver-pack/3`) & `kcomp.meta.json`

### 2.1 Separate `codeTemplates` (Configurator Init) from `example` (Standalone Runnable Sketch)

Every `DriverSpec` in `pack-core.json` provides **both**:

1. **`codeTemplates: Record<string, DriverCodeTemplate>`** — Parameterized, minimal, fail-fast hardware initialization templates consumed directly by `src/core/codegen/hardware-emitter.ts`:
   ```json
   {
     "includes": ["#include <kcomp_bmp280.h>"],
     "defines": [],
     "globals": [],
     "helpers": [],
     "setup": [
       "if (!initBMP280()) {",
       "  Serial.println(F(\"CRITICAL ERROR: BMP280 init failed! Check wiring.\"));",
       "  while (1);",
       "}"
     ],
     "loop": [
       "// float tempC = getBMP280Temperature(); float pa = getBMP280Pressure();"
     ]
   }
   ```
2. **`example: { code, sourceFile?, ciCompiled? }`** — Standalone, plain-text minimal runnable example sketch shown in the configurator Info Modal (syntax-highlighted by the configurator UI, 1-click Copy) and exported to RAG docs:
   ```json
   "example": {
     "code": "#include <kcomp_bmp280.h>\n\nvoid setup() {\n  Serial.begin(115200);\n  if (!initBMP280()) {\n    Serial.println(F(\"BMP280 not found!\"));\n    while (1);\n  }\n}\n\nvoid loop() {\n  Serial.println(getBMP280Temperature());\n  delay(1000);\n}\n",
     "sourceFile": "libraries/kcomp_bmp280/examples/BMP280_Basic/BMP280_Basic.ino",
     "ciCompiled": true
   }
   ```

### 2.2 Configurator `codeTemplates` Rules & Placeholders

The configurator resolves templates in this exact order for a placed component `compId` (and optional `variantKey`, e.g. `"dual"` for 2× `tb6612fng`):

1. `driver.codeTemplates[variantKey]` *(when a variant is active, e.g. `"dual"`)*
2. `driver.codeTemplates[compId]` *(for shared multi-component drivers: `mq_sensors` and `servo_sg90`)*
3. `driver.codeTemplates.default`

For onboard OLED, Full mode uses driver `oled` (`codeTemplates.default`) and Paged mode uses driver `oled_paged` (`codeTemplates.default`).

**Supported placeholders resolved by `hardware-emitter.ts`:**

| Placeholder | Meaning | Example Output |
| :--- | :--- | :--- |
| `{{PIN_<codeKey>}}` | Active board pin assigned to the component pin with matching `codeKey` in `components.json` | `D6`, `A0`, `3` |
| `{{SUFFIX}}` | Multi-instance disambiguation suffix (`""` if 1 instance, `"_1"`, `"_2"`, … if ≥ 2 instances) | `""`, `"_1"`, `"_2"` |
| `{{SERVO_SLOT}}` | Sequential 0-based slot index across all active `sg90-180`, `sg90-360`, and `hcsr04-sg90` instances | `0`, `1`, `2`, `3` |
| `{{I2C_ADDR}}` | *(Optional)* Active I²C address macro/literal; alternatively keep `initXxx()` with 0 args and `hardware-emitter.ts` automatically injects `<COMP>_I2C_ADDR` when `i2cAddrOverride` is set | `BMP280_I2C_ADDR` or `0x77` |

**Mandatory author rules for `codeTemplates`:**
- **Fail-fast `setup`:** If the driver's `init*()` returns `bool`, halt on failure with `Serial.println(F("CRITICAL ERROR: ..."));` + `while (1);`.
- **Non-blocking `loop`:** Never emit `delay(...)`, demo `Serial.println(...)`, or demo melodies/callbacks (`helpers`) in configurator `codeTemplates`.
  - Lines starting with `//` become loop usage hints (deduplicated).
  - Executable lines (not starting with `//`) become service calls in `loop()` (e.g. `updateMotors();`, `KY039Data hb = updateKY039();`).
  - `hardware-emitter.ts` automatically appends `loopContract.updateFn` if no executable call with the same function stem (`fnName(`) was already emitted — so `as7343` with commented `// if (updateAS7343()) ...` automatically gets `updateAS7343();`, while `ky039` with executable `KY039Data hb = updateKY039();` emits exactly one `updateKY039()` call.
- **I²C address overrides:** Keep default-address init calls as `initXxx()` (zero arguments, relying on the header's default parameter, e.g. `initBMP280()`), or use `{{I2C_ADDR}}`. Avoid hardcoding `BMP280_ADDR_DEFAULT` inside `codeTemplates` if `initBMP280()` has a default parameter, so `i2cAddrOverride` substitution (`initBMP280(BMP280_I2C_ADDR)`) remains clean and uniform.
- **CI Hygiene:** Zero policy-forbidden vendor/bus terms (per `AGENTS.md` §2.4 and `driver-pack-validator.ts`) in comments, strings, or example code.

### 2.3 Complete Reference Map of All 39 `kcomp-avr-v2` Drivers

Below is the exact set of `codeTemplates` currently proven against all configurator unit & contract tests (derived 1:1 from `components.json` and `src/boards/kcomp-v2/pinmap.ts`).

#### A. Onboard & Virtual Drivers (10 Drivers)

| `driverId` | `componentIds` | Template Key | Canonical Configurator `codeTemplates` |
| :--- | :--- | :--- | :--- |
| `oled` | `["onboard_oled"]` | `default` | `includes`: `["#include <kcomp_oled.h>"]`<br>`setup`: `["if (!initDisplay()) {", "  Serial.println(F(\"CRITICAL ERROR: OLED init failed!\"));", "  while (1);", "}"]`<br>`loop`: `[]` |
| `oled_paged` | `["onboard_oled"]` | `default` | `includes`: `["#include <kcomp_oled_paged.h>"]`<br>`setup`: `["if (!initDisplay()) {", "  Serial.println(F(\"CRITICAL ERROR: OLED (paged) init failed!\"));", "  while (1);", "}"]`<br>`loop`: `["// Use paged draw loop to save ~894 B SRAM"]` |
| `oled_grid` | `["oled_grid"]` | `default` | `includes`: `["#include <kcomp_oled_paged.h>", "#include <kcomp_oled_grid.h>"]` *(used via `kcomp_oled_grid` structure pattern; move demo grid snippet to `example.code`)* |
| `joystick` | `["onboard_joystick"]` | `default` | `includes`: `["#include <kcomp_joystick.h>"]`<br>`setup`: `["initJoystick();"]`<br>`loop`: `["// int x = getJoystickXValue(); int y = getJoystickYValue();"]` |
| `led` | `["onboard_led"]` | `default` | `includes`: `["#include <kcomp_led.h>"]`<br>`setup`: `["initLed();"]`<br>`loop`: `[]` |
| `potentiometer` | `["onboard_pot"]` | `default` | `includes`: `["#include <kcomp_potentiometer.h>"]`<br>`setup`: `["initPotentiometer();"]`<br>`loop`: `["// uint8_t val = getPotentiometerValue(); // 0..100%"]` |
| `button_start` | `["onboard_start"]` | `default` | `includes`: `["#include <kcomp_button_start.h>"]`<br>`setup`: `["initButtonStart();"]`<br>`loop`: `["updateButtonStart();"]` *(no demo `helpers`)* |
| `button_select` | `["onboard_select"]` | `default` | `includes`: `["#include <kcomp_button_select.h>"]`<br>`setup`: `["initButtonSelect();"]`<br>`loop`: `["updateButtonSelect();"]` *(no demo `helpers`)* |
| `buzzer` | `["onboard_buzzer"]` | `default` | `includes`: `["#include <kcomp_buzzer.h>"]`<br>`setup`: `["initBuzzer();"]`<br>`loop`: `["updateBuzzer();"]` *(no demo melody)* |
| `distance` | `["onboard_distance"]` | `default` | `includes`: `["#include <kcomp_distance.h>"]`<br>`setup`: `["initDistanceSensor();"]`<br>`loop`: `["// int16_t distMM = getDistanceMM();"]` |

#### B. External Module Drivers (29 Drivers Covering 34 `componentIds`)

| `driverId` | `componentIds` | Required Placeholders (`codeKey`) | Template Key(s) & Canonical Configurator `codeTemplates` |
| :--- | :--- | :--- | :--- |
| `aht10` | `["aht10"]` | *(I²C `0x38`)* | `default`: `#include <kcomp_aht10.h>` · `if (!initAHT10()) { Serial.println(F("CRITICAL ERROR: AHT10 init failed! Check wiring.")); while (1); }` · `loop`: `// float tempC = getAHT10Temperature(); float hum = getAHT10Humidity();` |
| `bmp280` | `["bmp280"]` | *(I²C `0x76`/`0x77`)* | `default`: `#include <kcomp_bmp280.h>` · `if (!initBMP280()) { Serial.println(F("CRITICAL ERROR: BMP280 init failed! Check wiring.")); while (1); }` · `loop`: `// float tempC = getBMP280Temperature(); float pa = getBMP280Pressure();` |
| `ds18b20` | `["ds18b20"]` | `{{PIN_DQ}}`, `{{SUFFIX}}` | `default`: `defines`: `#define DS18B20_PIN{{SUFFIX}} {{PIN_DQ}}` · `setup`: `if (!initDS18B20(DS18B20_PIN{{SUFFIX}})) { ... while (1); }`, `requestDS18B20();` · `loop`: `// DS18B20Data ds = getDS18B20Data(); if (ds.isValid) { /* ds.temperatureC */ requestDS18B20(); }` |
| `mq_sensors` | `["mq2", "mq3", "mq7", "mq135"]` | `{{PIN_SIG}}` | **4 per-component keys (`mq2`, `mq3`, `mq7`, `mq135`):**<br>- `mq2`: `#define MQ2_PIN {{PIN_SIG}}` · `initMQSensor(MQ2_PIN, MQ_SENSOR_MQ2);`, `calibrateMQSensor(MQ2_PIN);`<br>- `mq3`: `#define MQ3_PIN {{PIN_SIG}}` · `initMQSensor(MQ3_PIN, MQ_SENSOR_MQ3);`, `calibrateMQSensor(MQ3_PIN);`<br>- `mq7`: `#define MQ7_PIN {{PIN_SIG}}` · `initMQSensor(MQ7_PIN, MQ_SENSOR_MQ7);`, `calibrateMQSensor(MQ7_PIN);`<br>- `mq135` (and `default`): `#define MQ135_PIN {{PIN_SIG}}` · `initMQSensor(MQ135_PIN, MQ_SENSOR_MQ135);`, `calibrateMQSensor(MQ135_PIN);`<br>Each with `loop`: `// uint8_t score = getMQSensorScore(MQ<N>_PIN); uint8_t status = getMQSensorStatus(MQ<N>_PIN);` |
| `soil_sensor` | `["soil-moisture"]` | `{{PIN_SIG}}`, `{{SUFFIX}}` | `default`: `defines`: `#define SOIL_PIN{{SUFFIX}} {{PIN_SIG}}` · `setup`: `initSoilSensor(SOIL_PIN{{SUFFIX}});`, `setSoilSensorCalibration(560, 220);` · `loop`: `// uint8_t moisture = getSoilSensorMoisture();` |
| `sps30` | `["sps30"]` | *(I²C `0x69`)* | `default`: `if (!initSPS30()) { ... while (1); }` · `loop`: `// SPS30Data pm = getSPS30Data(); // if (pm.isValid) pm.pm2_5, pm.pm10_0` |
| `as7331` | `["as7331"]` | *(I²C `0x74`)* | `default`: `if (!initAS7331()) { ... while (1); }` · `loop`: `// float uva = getAS7331_UVA(); float uvb = getAS7331_UVB();` |
| `as7343` | `["as7343"]` | *(I²C `0x39`)* | `default`: `if (!initAS7343()) { ... while (1); }` · `loop`: `// if (updateAS7343()) { AS7343Data spec = getAS7343Data(); }` *(service `updateAS7343();` added via `loopContract`)* |
| `gy302` | `["gy302"]` | *(I²C `0x23`/`0x5C`)* | `default`: `if (!initGY302()) { ... while (1); }` · `loop`: `// float lux = getGY302Lux();` |
| `paj7620` | `["paj7620u2"]` | *(I²C `0x73`)* | `default`: `setup`: `if (!initPAJ7620()) { ... while (1); }`, `setPAJ7620CooldownMs(250);` · `loop`: `updatePAJ7620();`, `// uint8_t gesture = getPAJ7620Gesture();` |
| `tcs34725` | `["tcs34725"]` | *(I²C `0x29`)* | `default`: `setup`: `if (!initColorSensor()) { ... while (1); }` · `loop`: `updateColorSensor();`, `// uint8_t col = estimateColor(); const char* name = getColorName(col);` |
| `bmi160` | `["bmi160"]` | *(I²C `0x69`/`0x68`)* | `default`: `setup`: `if (!initBMI160()) { ... while (1); }` · `loop`: `// BMI160Data imu = getBMI160Data(); // imu.angleX (Pitch), imu.angleY (Roll), imu.angleZ (Yaw)` |
| `hx711` | `["hx711"]` | `{{PIN_DT}}`, `{{PIN_SCK}}` | `default`: `defines`: `#define HX711_DT_PIN {{PIN_DT}}`, `#define HX711_SCK_PIN {{PIN_SCK}}` · `setup`: `initHX711(HX711_DT_PIN, HX711_SCK_PIN);`, `setHX711Scale(HX711_SCALE_1KG); // Or calibrateHX711(knownWeightGrams)`, `tareHX711(10);` · `loop`: `// if (isHX711Ready()) { float weight_g = getHX711Weight_g(5); }` |
| `ina219` | `["ina219"]` | *(I²C `0x40`)* | `default`: `setup`: `if (!initINA219()) { ... while (1); }` · `loop`: `// float v = getINA219BusVoltage_V(); float mA = getINA219Current_mA();` |
| `ld2410` | `["ld2410c"]` | `{{PIN_RX}}`, `{{PIN_TX}}` | `default`: `defines`: `#define LD2410_RX_PIN {{PIN_RX}}`, `#define LD2410_TX_PIN {{PIN_TX}}` · `setup`: `if (!initLD2410(LD2410_RX_PIN, LD2410_TX_PIN, 9600)) { ... while (1); }` · `loop`: `updateLD2410();`, `// if (isLD2410PresenceDetected()) { int16_t cm = getLD2410DistanceCM(); }` |
| `tof400c` | `["vl53l1x"]` | *(I²C `0x29`)* | `default`: `setup`: `if (!initTOF400C()) { ... while (1); }` · `loop`: `// TOF400CData tof = getTOF400CData(); // if (tof.isValid) tof.distanceMM` |
| `as608` | `["as608"]` | `{{PIN_RX}}`, `{{PIN_TX}}` | `default`: `defines`: `#define FP_RX_PIN {{PIN_RX}}`, `#define FP_TX_PIN {{PIN_TX}}` · `setup`: `if (!initAS608(FP_RX_PIN, FP_TX_PIN, 57600)) { ... while (1); }` · `loop`: `// int16_t id = scanAS608Fingerprint();` |
| `ky039` | `["ky039"]` | `{{PIN_SIG}}` | `default`: `defines`: `#define KY039_PIN {{PIN_SIG}}` · `setup`: `initKY039(KY039_PIN);` · `loop`: `KY039Data hb = updateKY039();`, `// if (hb.beatDetected) { /* hb.bpm */ }` |
| `max30102` | `["max30102"]` | *(I²C `0x57`)* | `default`: `setup`: `if (!initMAX30102()) { ... while (1); }` · `loop`: `updateMAX30102();`, `// uint16_t bpm = getMAX30102HeartRate(); uint8_t spo2 = getMAX30102SpO2();` |
| `drv2605l` | `["drv2605l"]` | *(I²C `0x5A`)* | `default`: `setup`: `if (!initDRV2605L()) { ... while (1); }`, `setDRV2605LRomMode();` · `loop`: `// playDRV2605LEffect(VIBE_STRONG_CLICK_100);` |
| `motor_i2c` | `["tb6612fng"]` | *(I²C `0x30` + optional `0x2F`)* | **2 keys (`default` + `dual`):**<br>- `default`: `setup`: `if (!initMotorI2C(0x30)) { Serial.println(F("CRITICAL ERROR: TB6612FNG (0x30) init failed! Check wiring.")); while (1); }` · `loop`: `updateMotors();`<br>- `dual`: `setup`: `if (!initMotorI2C(0x30, 0x2F)) { Serial.println(F("CRITICAL ERROR: TB6612FNG 4WD (0x30 + 0x2F) init failed! Check wiring.")); while (1); }` · `loop`: `updateMotors();` |
| `servo_sg90` | `["sg90-180", "sg90-360", "hcsr04-sg90"]` | `{{PIN_PWM}}`, `{{PIN_TRIG}}`, `{{PIN_ECHO}}`, `{{SUFFIX}}`, `{{SERVO_SLOT}}` | **3 per-component keys (`sg90-180` / `default`, `sg90-360`, `hcsr04-sg90`):**<br>- `sg90-180` (+ `default`): `#define SERVO180_PIN{{SUFFIX}} {{PIN_PWM}}` · `initServo({{SERVO_SLOT}}, SERVO180_PIN{{SUFFIX}}, SERVO_TYPE_180);` · `// setServoAngle({{SERVO_SLOT}}, 90);`<br>- `sg90-360`: `#define SERVO360_PIN{{SUFFIX}} {{PIN_PWM}}` · `initServo({{SERVO_SLOT}}, SERVO360_PIN{{SUFFIX}}, SERVO_TYPE_360);` · `// setServoSpeed({{SERVO_SLOT}}, 0);`<br>- `hcsr04-sg90`: `#define RADAR_TRIG_PIN {{PIN_TRIG}}`, `#define RADAR_ECHO_PIN {{PIN_ECHO}}`, `#define RADAR_SERVO_PIN {{PIN_PWM}}` · `pinMode(RADAR_TRIG_PIN, OUTPUT);`, `pinMode(RADAR_ECHO_PIN, INPUT);`, `initServo({{SERVO_SLOT}}, RADAR_SERVO_PIN, SERVO_TYPE_180);` · `// setServoAngle({{SERVO_SLOT}}, 90); digitalWrite(RADAR_TRIG_PIN, HIGH); delayMicroseconds(10); digitalWrite(RADAR_TRIG_PIN, LOW);` |
| `vibration_motor` | `["vib-motor"]` | `{{PIN_PWM}}`, `{{SUFFIX}}` | `default`: `defines`: `#define VIB_MOTOR_PIN{{SUFFIX}} {{PIN_PWM}}` · `setup`: `initVibrationMotor(VIB_MOTOR_PIN{{SUFFIX}});` · `loop`: `updateVibrationMotor();`, `// pulseVibrationMotor(200, 200);` |
| `ch9329_hid` | `["ch9329"]` | `{{PIN_RX}}`, `{{PIN_TX}}` | `default`: `defines`: `#define HID_RX_PIN {{PIN_RX}}`, `#define HID_TX_PIN {{PIN_TX}}` · `setup`: `initCH9329(HID_RX_PIN, HID_TX_PIN);` · `loop`: `// moveCH9329Mouse(dx, dy); // or typeCH9329Text("Hi");` |
| `esp8266` | `["esp8266"]` | *(onboard wireless slot D6/D7)* | `default`: `defines`: `#define WIFI_RX_PIN 6 // S1-7 ON`, `#define WIFI_TX_PIN 7 // S1-8 ON` *(verify D6/D7 RX/TX crossover against K-Comp V2 PCB & `kcomp_esp8266.h` — `v2.0.0-rc4` had 7/6 while `components.json` had 6/7!)* · `setup`: `if (!initESP8266(WIFI_RX_PIN, WIFI_TX_PIN, "YOUR_SSID", "YOUR_PASS", 9600)) { ... while (1); }` · `loop`: `// if (getESP8266Available() > 0) { int c = readESP8266(); }` |
| `ir_receiver_21_button` | `["ir-rx"]` | `{{PIN_OUT}}` | `default`: `defines`: `#define IR_RX_PIN {{PIN_OUT}}` · `setup`: `initIRReceiver(IR_RX_PIN);` · `loop`: `// if (isIRAvailable()) { uint32_t cmd = getIRCommand(); /* IR_BTN_POWER, ... */ }` |
| `ir_transmitter` | `["ir-tx"]` | `{{PIN_DAT}}` | `default`: `defines`: `#define IR_TX_PIN {{PIN_DAT}}` · `setup`: `initIRTransmitter(IR_TX_PIN);` · `loop`: `// sendIR21Button(IR_BTN_POWER); // or sendIRSonyTV / sendIRSamsungTV / sendIRAcerBeamer` |
| `neo6m_gps` | `["gy-neo6m"]` | `{{PIN_RX}}`, `{{PIN_TX}}` | `default`: `defines`: `#define GPS_RX_PIN {{PIN_RX}}`, `#define GPS_TX_PIN {{PIN_TX}}` · `setup`: `if (!initGPS(GPS_RX_PIN, GPS_TX_PIN, 9600)) { ... while (1); }` · `loop`: `updateGPS();`, `// GPSData gps = getGPSData(); // if (gps.valid) gps.latitude, gps.longitude` |
| `pn532` | `["pn532"]` | *(I²C `0x24`)* | `default`: `setup`: `if (!initPN532()) { Serial.println(F("CRITICAL ERROR: PN532 NFC init failed! Check I2C mode DIP.")); while (1); }` · `loop`: `// if (scanPN532Tag() == PN532_OK) { uint8_t type = getPN532TagType(); }` |

### 2.4 CI Compile Gate for `example.code` in `k-comp-next`

In `k-comp-next` CI (e.g. `tools/verify_examples.py` or a step in the build workflow):
- Compile every driver's `example.code` (all 39 drivers) against `kcomp:avr:kcomp_v2` using the packaged `kcomp_*.h` headers.
- Set `"ciCompiled": true` on `DriverSpec.example` only when the CI compile check covers it.
- Verify that every `codeTemplates.*` entry compiles as well when its placeholders (`{{PIN_*}}`, `{{SUFFIX}}`, `{{SERVO_SLOT}}`, `{{I2C_ADDR}}`) are substituted with dummy valid pins (`2`/`3`/`A0`/`0`/`0x76`).

---

## 3. Part B — `pack-l10n.{en,de,sq}.json` (`kcomp-driver-pack-l10n/3`)

Replace monolithic `guideHtml` / `labTasksHtml` blobs in `pack-l10n.{en,de,sq}.json` with clean structured fields so `src/core/doc-sections.ts` HTML regex scraping can be deleted completely in `k-comp-configurator`.

### 3.1 Structured `drivers.<driverId>` Entry

```json
"bmi160": {
  "title": "BMI160 6-Axis Motion Sensor (Accelerometer & Gyroscope)",
  "summary": "Zero-heap I2C driver for the GY-BMI160 6-axis IMU ...",
  "intro": "This library handles the trigonometry required to turn raw acceleration and gyro rates into pitch, roll, and yaw angles.",
  "cardinalityNote": "Stores active I2C address and yaw accumulator in static globals; supports 1 active instance.",
  "loopHint": "Call getBMI160Data() at least every 50 ms (>= 20 Hz) for stable yaw integration.",
  "apiDocs": { "...": { "desc": "...", "returns": "..." } },
  "pitfalls": [
    { "id": "yaw_drift", "severity": "warning", "category": "timing", "text": "..." }
  ],
  "sections": [
    {
      "id": "data_structure",
      "title": "📦 The Data Structure",
      "bodyHtml": "<p>When you call <code>getBMI160Data()</code>, you receive a <code>BMI160Data</code> struct:</p><table>...</table>"
    }
  ],
  "exampleTitle": "📝 Sample Program",
  "exampleNote": "Reads tilt angles from the BMI160 and prints them to the Serial Monitor."
}
```

**Export rules for `drivers.<driverId>`:**
- **Omit `guideHtml` and `labTasksHtml`** from `pack-l10n.*.json` (keep lab tasks in standalone PDFs if desired; the configurator hides lab tasks since `#41`).
- **Omit `Function Reference` tables** from `sections[]` (the configurator renders the interactive click-to-copy API card from `DriverSpec.api` + `apiDocs`).
- **Omit `Sample Program`** from `sections[]` (the configurator renders `DriverSpec.example.code` with its own theme-aware syntax highlighter + Copy button, using optional `exampleTitle` & `exampleNote`).
- **Keep only genuine value-add reference sections in `sections[]`** (currently 16 drivers):
  - Struct tables (`Data Structure`): `as7343`, `bmi160`, `ds18b20`, `ky039`, `neo6m_gps`, `sps30`, `tof400c`
  - Enums / Macros / Lookup tables: `buzzer` (*Musical Notes*), `ch9329_hid` (*Hidden Key Map*), `drv2605l` (*Predefined Macros*), `joystick` (*Joystick Directions*), `pn532` (*Tag Types & Slot Architecture*), `sps30` (*The Enums*)
  - Concept / Implementation guides: `button_start` & `button_select` (*Using Events*), `oled` (*Framebuffer*, *Layout Macros*), `oled_paged` (*Paging Concept*)

### 3.2 Structured `physics.<componentId>` Entry (Transitional Until `#46`)

> Note: In Step 3 (`#46`), Layer-1 hardware physics & didactic guides will move to `catalog/modules/<id>/guide.{en,de,sq}.md` in the configurator. Exporting structured fields in `physics.<componentId>` here lets Step 2 (`#45`) delete `src/core/doc-sections.ts` immediately and gives `#46` a lossless 1:1 migration source.

```json
"bmi160": {
  "summary": "The BMI160 is a 6-axis Inertial Measurement Unit combining a 3-axis accelerometer and 3-axis gyroscope to measure tilt, shock, and rotation.",
  "ideas": [
    "Self-balancing robot or tilt-controlled marble game",
    "Fall / impact detector",
    "Gesture-controlled pointer"
  ],
  "electrical": "Short single-paragraph electrical explanation...",
  "electricalSections": [
    {
      "id": "electrical",
      "title": "⚡ Electrical Explanation",
      "bodyHtml": "<ul><li><strong>Accelerometer:</strong> ...</li><li><strong>Gyroscope:</strong> ...</li></ul>"
    }
  ],
  "facts": [
    { "label": "Interface", "value": "I²C (0x69 default, 0x68 alt)" },
    { "label": "Supply Voltage", "value": "3.3 V – 5 V" }
  ],
  "flowDir": "in",
  "flow": ["Gravity / Motion", "MEMS Sensor", "16-bit ADC", "I2C (SDA/SCL)", "MCU"],
  "flowNote": "Shares I2C bus (SDA/SCL).",
  "hardwarePitfalls": [
    { "id": "i2c_addr", "severity": "tip", "category": "wiring", "text": "..." }
  ]
}
```

**Export rules for `physics.<componentId>`:**
- **Omit `guideHtml`** and **never embed static `.kcomp-signal-flow` SVGs** (the configurator renders theme-native signal flow chains from `flowDir` + `flow` + `flowNote`).
- Preserve the 7 modules that currently have an extra physics concept subsection as a second item in `electricalSections[]`: `drv2605l`, `sg90-180`, `sg90-360`, `hcsr04-sg90`, `onboard_joystick`, `onboard_led`, `onboard_pot`.
- Sanitization (enforced by configurator validator): every HTML string in `sections[].bodyHtml` and `electricalSections[].bodyHtml` must contain **zero** `<script>`, `<iframe>`, `<object>`, `<embed>`, `<filter>`, `on*=`, `javascript:`, or policy-forbidden vendor/bus terms (per `AGENTS.md` §2.4).

---

## 4. Verification & Sync Checklist

### In `andkuc/k-comp-next`:
1. Update `kcomp.meta.json` across all 39 libraries with parameterized `codeTemplates` (per Section 2.3) and separate `example` metadata.
2. Update `tools/generate_manifest.py` to:
   - Emit `DriverSpec.codeTemplates` + `DriverSpec.example` in `dist/packs/kcomp-avr-v2/pack-core.json`.
   - Emit structured `drivers.*` and `physics.*` fields in `dist/packs/kcomp-avr-v2/pack-l10n.{en,de,sq}.json` (without `guideHtml` / `labTasksHtml`).
   - Keep generating existing standalone PDFs (`dist/docs/<slug>/<slug>.{en,de,sq}.pdf`) and `docRef.pdfPath` untouched.
3. Validate generated JSONs against the updated Draft 2020-12 schemas (`kcomp-driver-pack-v3.schema.json`, `kcomp-driver-pack-l10n-v3.schema.json`, `kcomp-meta-v3.schema.json`).
4. Run CI compile checks for all 39 `example.code` sketches and placeholder-instantiated `codeTemplates` against `kcomp:avr:kcomp_v2`.
5. Tag and publish the updated release (e.g. `v2.0.0-rc5`).

### Back in `andkuc/k-comp-configurator` (Clean-Break Completion of `#45`):
1. Pull the updated pack:
   ```bash
   # bump "ref" for kcomp-avr-v2 in sync-sources.json to v2.0.0-rc5, then:
   npm run pack:sync
   ```
   *(or `npm run pack:sync -- --local ../k-comp-next` during local testing; never commit a `local:` lock)*
2. Wire `src/core/codegen/hardware-emitter.ts` directly to `DriverPack.codeTemplates` (with `helpers`, `{{I2C_ADDR}}`, `dual`, `<compId>`, and `oled_paged` support).
3. Delete all **34** duplicate `code` blocks from `src/catalog/components.json` and all **8** K-Comp-V2 onboard `code`/`codeFull`/`codePaged` blocks from `src/boards/kcomp-v2/pinmap.ts` (retaining only the 16 non-pack external modules and 2 ESP32-S3 onboards).
4. Switch `src/ui/modals/info-sections.ts` and `scripts/export-rag-docs.mjs` directly onto the structured fields + `DriverSpec.example`, and delete HTML regex scraping in `src/core/doc-sections.ts` (moving `mergeInfoPitfalls` to a pure DOM-free utility).
5. Update `scripts/inspect-pack.mjs`, tests (`integrity.test.ts`, `architecture.test.ts`, `driver-pack-contract.test.ts`, `scripts.test.mjs`), `docs/howto/*.md`, and mark `#45` `done` in `docs/BACKLOG.md`.
6. Run `npm run check` and confirm 100% green.
