# MicroPython ESP32-S3 — Milestone M3 (`micropython-esp32` Driver-Pack v3) Decision Log

> **Status:** `ON HOLD / PARKED` (tracked in [`docs/BACKLOG.md`](./BACKLOG.md) as `#31`; `M1` and `M2` were `#18`, closed in [`docs/BACKLOG_DONE.md`](./BACKLOG_DONE.md))  
> **Prerequisites already shipped:**
> - **M1 (Done):** Pluggable `CodeEmitter` registry (`src/core/codegen/`), `micropython-esp32` profile on ESP32-S3 (`machine.Pin`, `I2C`, `ADC.ATTN_11DB`, `PWM`, `UART`, `neopixel`, `network`), all structure blocks with `time.ticks_ms()`/`time.ticks_diff()`, zero-dependency Python syntax highlighter, `.py` export & language-aware UI labels.
> - **M2 (Done):** Zero-dependency serverless Web Serial Raw-REPL uploader (`MicroPythonReplFlasher`), standalone Layer-0 `_kcomp_selftest.py` (`@KTEST` protocol without touching `main.py`), and Device Workspace **`Upload & Run .py`** & **`Run Self-Test (.py)`** controls (100% serverless, no compile server needed).

---

## 1. Why M3 Is Intentionally Parked

M1 + M2 already deliver ~80% of practical classroom value for ESP32-S3 + MicroPython with near-zero maintenance burden.  
Before investing effort into curating and maintaining Python module drivers, the **ecosystem & classroom workflow questions below must be clarified with practitioners** so we avoid building redundant or unmaintained libraries.

### Explicitly Ruled Out
- **No C-Wrapper / Custom MicroPython Firmware around AVR `kcomp_*.h` libraries:** Wrapping existing AVR/C++ drivers as MicroPython *User C Modules* requires maintaining custom `.bin` firmware builds per update, breaks direct code inspection for students, and adds high complexity for little gain (time-critical protocols like NeoPixel, OneWire, and RMT pulses are already built into stock ESP32 MicroPython in C).

---

## 2. Open Decisions to Clarify Before Starting M3

### Q1. Driver Distribution & On-Device `/lib/` Strategy
Because MicroPython executes on-device without a desktop linker, any external `import` requires the `.py` file to exist in the ESP32 flash filesystem (`/lib/*.py`), otherwise `ImportError` occurs at runtime.

| Option | Strategy | Pros | Trade-offs |
| :--- | :--- | :--- | :--- |
| **A. Built-ins Only** | Only use modules baked into stock ESP32 MicroPython (`machine`, `neopixel`, `onewire`, `ds18x20`, `dht`, `network`, `time_pulse_us`) + short inline helpers. | 0 external files, 100% self-contained `main.py`, zero maintenance. | Complex I²C sensors (`BMP280`, `BMI160`, `VL53L1X`, `INA219`) clutter `main.py`. |
| **B. Curated Pure-Python `/lib/*.py` + Auto-Deploy** *(Recommended if building a pack)* | Ship a small, MIT-licensed, API-consistent set of single-file drivers. On **Upload & Run .py**, Raw-REPL checks `os.listdir('lib')` and uploads only missing drivers automatically. | 1-click offline classroom workflow, clean `main.py`, readable 60–100 LOC drivers ("transparent hardware"), zero `mip`/Wi-Fi friction. | Requires curating, testing on real ESP32-S3 hardware, and maintaining 6–12 Python files. |
| **C. External Community / `mip` Names Only** | Emit standard `import` names expected to be pre-installed via Thonny / `mip`. | Zero driver bundling. | Broken out-of-the-box UX (`ImportError` unless students install packages manually). |

> **Hybrid B+C:** Use standard, idiomatic module names/APIs compatible with Thonny/`mip`, plus optional Raw-REPL auto-deploy to `/lib/` when a driver is missing on the board.

### Q2. Target Python API Style
- **Recommended:** **Idiomatic Python OOP** (e.g., `bmp = BMP280(i2c, addr=BMP280_ADDR); temp = bmp.temperature`):
  - Naturally multi-instance (2× BMP280 on `0x76`/`0x77` or multiple DS18B20 buses without AVR singleton limits).
  - Teaches the pedagogical contrast along the **Sliding Scale of Abstraction** (Flat-C on 2 KB SRAM ATmega328P vs. clean Python objects on 512 KB SRAM ESP32-S3).
  - Compatible with existing MicroPython teaching material.
- **Alternative:** Mirror K-Comp Flat-C function names (`init_bmp280()`, `get_bmp280_temperature()`). Less idiomatic in Python and harder to reconcile with external tutorials.

### Q3. Classroom Module Scope (Wave 1)
Instead of covering all 47 catalog modules, start with a focused **6–12 module Wave 1** (all uncovered modules continue to fall back cleanly to the M1 `machine` pin/bus scaffold):
- **Zero-driver stock firmware modules:** `onboard_rgb_led` (`neopixel`), `onboard_wifi` (`network`), `ds18b20` (`onewire` + `ds18x20`), `sg90-180` / `sg90-360` (`PWM` 50 Hz helper), `soil-moisture` / `mq2` / `mq135` (`ADC.ATTN_11DB`), `cardkb` (direct 1-byte `i2c.readfrom(0x5F, 1)`), `vib-motor` (`PWM`).
- **Candidate external I²C modules:** `bmp280`, `aht10`, `gy302` (BH1750), `ina219`, `vl53l1x`, `bmi160`, `tb6612fng`.
- **Catalog check:** Clarify whether external standalone modules frequently used with ESP32 + MicroPython are needed in `components.json` (e.g., external I²C OLED `SSD1306`/`SH1106`, standalone `HC-SR04`, `DHT11`/`DHT22`).

### Q4. Single Source of Truth (SSOT) Location
- **Option A — In-Repo Pilot (`src/catalog/packs/micropython-esp32/`):** Fast iteration, zero cross-repo sync overhead, immediately verified by `driver-pack-contract.test.ts`.
- **Option B — Companion Repo (e.g. `andkuc/k-comp-micropython`, analogous to `k-comp-next`):** Best if collaborators want to contribute drivers, lab sheets, and localized docs independently via `npm run pack:sync`.
- *Note:* Both options share the exact same `kcomp-driver-pack/3` schema, so starting with Option A and promoting to Option B later is lossless.

### Q5. Practitioner Alignment Checklist (Ask Before Coding)
1. Which **5–10 concrete modules** are actually used with students on ESP32 + MicroPython?
2. Does the instructor already rely on a **fixed set of existing `.py` libraries** (so we should match those imports/APIs rather than inventing another incompatible wrapper), or is **inconsistent third-party driver quality** the main pain point that a curated, unified Pure-Python set should solve?
3. Are any common ESP32 modules (external SSD1306 OLED, DHT22, standalone HC-SR04) missing from the current component catalog?

---

## 3. Ready-to-Wire Engineering Touchpoints (Once Unparked)

When Q1–Q5 are answered, the configurator architecture requires only small, clean extensions:
1. Register `micropython-esp32` (`kcomp-driver-pack/3` + `pack-l10n.{en,de,sq}.json`) in `src/catalog/driver-pack-registry.ts` (Layer-1 hardware physics docs are already shared automatically across profiles).
2. Let `src/core/codegen/micropython-emitter.ts` consult `getDriverForComponent(compId, activeProfile, board.mcu)?.codeTemplates?.default` with automatic fallback to the existing M1 `machine` scaffold.
3. Highlight Python API signatures in `src/ui/api-browser.ts` via `highlightPythonCode` when `pack.language === 'python'`.
4. *(If Option B chosen)* Add optional multi-file `/lib/` dependency upload check (`os.listdir('lib')`) to `MicroPythonReplFlasher` before uploading `main.py`.
5. Validate the real pack against `docs/schemas/kcomp-driver-pack-v3.schema.json` in `src/__tests__/driver-pack-contract.test.ts` and `scripts/inspect-pack.mjs`.
