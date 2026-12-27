# K-Comp Configurator — Pädagogisches & Technisches Konzept: Struktur-Muster (`#13`)

> **Status:** Abgestimmtes Zielkonzept (Basis für Ticket `#13` in [`docs/BACKLOG.md`](./BACKLOG.md))  
> **Ziel-Terminologie:** **Struktur-Muster** (DE) · **Structure Patterns** (EN) · **Modele Strukture** (SQ)  
> *(Hält den Begriff „Blöcke“ / „Blocks“ sauber für die visuelle Programmierung mit Blockly ab `v0.5.0` frei.)*

---

## 1. Pädagogischer Kompass & Zielbild

### 1.1 Leitidee: Losgelöst von Einzel-Anwendungen
Struktur-Muster im K-Comp Configurator sind **keine anwendungsspezifischen Spiel- oder Projekt-Generatoren**, sondern eine kuratierte Sammlung zeitloser **Standard-Programmiermuster der prozeduralen und Embedded-Programmierung**.

Sie folgen einem klaren vierstufigen Lernzyklus (**„Opt-In Scaffolding“** & **„Sliding Scale of Abstraction“**):

```text
  1. SEHEN              2. VERSTEHEN           3. BENUTZEN              4. SELBST BEHERRSCHEN
  ─────────             ────────────           ───────────              ─────────────────────
  Idiomatisches Muster  Diagramm + Erklärung   Als lauffähiges Gerüst   Gerüst bewusst abbauen
  direkt im Code-Tab    + Anti-Pattern-        im eigenen Projekt       und Muster frei im
  (Hover-Spotlight)     Vergleich im Guide     konfigurieren & testen   Editor selbst schreiben
```

**Hardware-Physik bleibt immer transparent:** Jedes Muster zeigt offen seinen echten Speicherbedarf (SRAM in Bytes auf ATmega328P), seine Zeit-Charakteristik (strikt nicht-blockierend, kein `delay()`), seine C-Typen (`uint8_t`, `volatile`, `#define`, `struct`) bzw. seine idiomatische MicroPython-Entsprechung. Es gibt **kein** verstecktes Black-Box-Framework.

### 1.2 Rolle heute (`v0.4.x`) und langfristig (`v0.5.0` Program Workspace)

| Phase | Rolle der Struktur-Muster | Technischer Mechanismus |
| :--- | :--- | :--- |
| **Heute (`v0.4.x`)** | Interaktive Lern- und Gerüst-Bausteine im Hardware-/Code-Tab | Deklarative Muster-Registry erzeugt sauberen, kompilier-/lauffähigen Flat-C/C++- und MicroPython-Code mit Zeilen-Spotlight (`data-block-id`). |
| **Ab `v0.5.0` (Program Workspace)** | **Makro-Baupläne** zum Initialisieren oder Ergänzen eines Projekts | Jedes Struktur-Muster lässt sich deterministisch in einen **`ProgramIR`-Teilbaum (`kcomp-ir/1`)** übersetzen, der gleichzeitig in **CodeMirror 6** (Text) und **Blockly** (visuell) erscheint — und danach frei bearbeitet werden kann. |

---

## 2. Zweischicht-Architektur & Taxonomie (6 Kern-Kategorien + Kontext)

Die historische Dreiteilung (`flow`, `time`, `hw`) vermischte allgemeine Programmierkonzepte mit K-Comp-V2-Spezialhardware. Künftig trennt der Katalog sauber in **zwei Schichten**:

### Schicht 1 — Universelle Struktur-Muster (immer verfügbar)
100 % board-, anwendungs- und sprachunabhängig. Jedes Muster funktioniert in **Flat-C (`kcomp-avr`)**, **C++ (`generic-scaffold` / `kcomp-portable`)** und **MicroPython (`micropython-esp32`)**.

| # | Kategorie-ID | Titel (DE) | Titel (EN) | Didaktischer Fokus |
| :---: | :--- | :--- | :--- | :--- |
| 1 | `structure` | **Programmstruktur & Ablauf** | Structure & Control Flow | EVA-Trennung, Zustände, deterministische Abläufe |
| 2 | `timing` | **Zeit & Taktung (Non-Blocking)** | Timing (Non-Blocking) | Kooperatives Multitasking ohne `delay()` / `sleep()` |
| 3 | `input` | **Eingabe, Interrupts & Protokolle** | Input, Interrupts & Protocols | Asynchrone Hardware-Ereignisse & robuste Befehls-Auswertung |
| 4 | `data` | **Datenstrukturen** | Data Structures | Statische Speicherstrukturen ohne Heap-Fragmentierung |
| 5 | `signal` | **Signale & Regelung** | Signals & Control | Rohwerte glätten, begrenzen, stabil schalten & sanft führen |
| 6 | `output_safety` | **Ausgabe, Diagnose & Sicherheit** | Output, Diagnostics & Safety | Gedrosselte Telemetrie/Plotter, Fehlercodes & Fail-Safe-Guards |

### Schicht 2 — Hardware-Kontext-Muster (`hw_context`, dynamisch)
Eine eigene, visuell klar abgesetzte Sektion am Ende des Auswahl-Dialogs. Sie erscheint **ausschließlich**, wenn Board, aktives Code-Profil **und** platzierte Hardware exakt passen (z. B. **niemals** K-Comp-V2-OLED-Grid oder `kcomp_button_start.h` auf einem ESP32-S3).

---

## 3. Stufenmodell & Skill-Presets („Sliding Scale“)

- **Alle 19 universellen Kern-Muster bleiben für alle Lernenden sichtbar** (kein künstliches Verstecken im Popup).
- Jedes Muster trägt eine klare **Kompetenzstufe** (`tier`):
  - **`L1` Einstieg (Beginner):** Fundamentale Muster für die ersten Programme (`eva`, `toggle`, `timer`, `map_clamp`, `telemetry`).
  - **`L2` Aufbau (Intermediate):** Klassische prozedurale & Embedded-Bausteine (`fsm`, `step_seq`, `oneshot`, `pin_interrupt`, `char_parser`, `data_struct`, `lookup_table`, `moving_average`, `hysteresis`, `slew_ramp`, `status_codes`, `safety_guard`).
  - **`L3` Vertiefung (Advanced):** Speicher- und protokollkritische Muster (`line_parser`, `ring_buffer`).
- **Im Auswahl-Popup:** Nutzer können die Übersicht per Filter-Pills nach **Alle | L1 | L2 | L3** filtern oder **nach Kategorie / nach Lernstufe gruppieren**. Das aktive Skill-Preset in `settingsStore` kann die empfohlene Stufe visuell hervorheben, sperrt aber keine Muster weg.
- **Kompakt-Modus (`Professional`):** Wird im Datenmodell vorgesehen (`verbosity: 'guided' | 'compact'`), aber **in Umsetzungswelle 1 noch nicht im UI aktiviert**. Die bestehende `Hints`-Umschaltung deckt vorerst das Ein-/Ausblenden von Erklär-Kommentaren ab.

---

## 4. Vollständiger Muster-Katalog (19 Kern-Muster + 5 Kontext-Muster)

### 4.1 Schicht 1 — Universelle Struktur-Muster

#### 1. Programmstruktur & Ablauf (`structure`)

| ID | Name (DE / EN) | Stufe | Max | Konfigurierbare Parameter | C/C++ (Flat-C) Kernelement | MicroPython-Äquivalent | SRAM (AVR) |
| :--- | :--- | :---: | :---: | :--- | :--- | :--- | :---: |
| `eva` | **EVA-Gliederung** / EVA Functions | `L1` | 1 | — | `readInputs()`, `updateLogic()`, `renderOutputs()` in `loop()` | `read_inputs()`, `update_logic()`, `render_outputs()` | 0 B |
| `toggle` | **Modus-Umschalter** / Active/Pause Toggle | `L1` | 1 | `varName` (Default `isActive`) | `bool isActive = false;` + `if (isActive) { ... } else { ... }` | `is_active = False` + `if is_active:` | 1 B |
| `fsm` | **Zustandsautomat (FSM)** / State Machine | `L2` | 1 | `states` (Default `IDLE, ACTIVE, ERROR`), `varName` (`systemState`) | Bewusst **`#define STATE_IDLE 0`** … + `uint8_t systemState` + `switch (systemState)` | `STATE_IDLE = 0` … + `system_state` + `if/elif` | 1 B |
| `step_seq` | **Schrittkette** / Non-Blocking Sequencer | `L2` | 1 | `steps` (2..8, Default 4), `name` (`seqStep`) | `uint8_t seqStep = 0; bool stepDone = false;` + `switch (seqStep)` ohne `delay()` | `seq_step = 0; step_done = False` + `if/elif` | 2 B |

#### 2. Zeit & Taktung (`timing`)

| ID | Name (DE / EN) | Stufe | Max | Konfigurierbare Parameter | C/C++ (Flat-C) Kernelement | MicroPython-Äquivalent | SRAM (AVR) |
| :--- | :--- | :---: | :---: | :--- | :--- | :--- | :---: |
| `timer` | **Intervall-Timer** / Interval Timer | `L1` | 3 | `name` (`tick`/`sensor`/`display`), `intervalMs` (10..60000) | `const uint16_t ..._INTERVAL_MS`, `unsigned long last...Time`, `millis() - last >= INTERVAL` | `..._INTERVAL_MS`, `time.ticks_ms()`, `time.ticks_diff(now, last) >= INTERVAL` | 4 B |
| `oneshot` | **Einmal-Timer / Timeout** / One-Shot Timer | `L2` | 2 | `name` (`timeout`/`cooldown`), `durationMs` (50..60000) | `...StartTime`, `bool ...Active`, einmalige Auslösung ohne versteckte FSM-Kopplung | `..._start_ms`, `..._active`, `time.ticks_diff(...)` | 5 B |

#### 3. Eingabe, Interrupts & Protokolle (`input`)

| ID | Name (DE / EN) | Stufe | Max | Konfigurierbare Parameter | C/C++ (Flat-C) Kernelement | MicroPython-Äquivalent | SRAM (AVR) |
| :--- | :--- | :---: | :---: | :--- | :--- | :--- | :---: |
| `pin_interrupt` | **Hardware-Interrupt (ISR)** / Pin Interrupt Handler | `L2` | 2 | `name` (`irqEvent`), `pin` (AVR: `D2` / `D3`, ESP32: freier GPIO), `edge` (`FALLING`/`RISING`/`CHANGE`), `mode` (`flag` / `counter`) | `volatile bool`/`volatile uint16_t` + kurze ISR (`IRAM_ATTR` auf ESP32-S3) + `attachInterrupt(digitalPinToInterrupt(...))` + sichere Auswertung im `loop()` (mit `noInterrupts()`/`interrupts()` bei 16-Bit-Zähler auf AVR!) | `Pin(PIN, Pin.IN, Pin.PULL_UP)` + `pin.irq(trigger=Pin.IRQ_FALLING, handler=...)` + Flag (Hinweis: keine Heap-Allokation in IRQ) | 1–2 B |
| `char_parser` | **Einzelzeichen-Parser** / Single-Char Parser | `L2` | 1 | `source` (`auto`/`serial`/UART/I²C), `chars` (`S, X, 1, 2`) | `if (stream.available()) { char cmd = stream.read(); switch (cmd) ... }` (0 B Array) | UART/I²C-Einzelzeichen + `if/elif cmd == ...` | 0 B |
| `line_parser` | **Zeilen-Parser (fester Puffer)** / Fixed-Buffer Line Parser | `L3` | 1 | `bufSize` (16..64, Default 32), `source` (`serial`/UART) | `char rxBuf[32]; uint8_t rxIdx = 0;` liest Zeichen bis `'\n'` mit Überlaufschutz & `'\0'`-Terminierung (kein dynamisches `String`-Objekt!) | Zeilenpufferung mit fester Maximallänge `RX_BUF_SIZE` + `strip()` | `bufSize + 2` B |

#### 4. Datenstrukturen (`data`)

| ID | Name (DE / EN) | Stufe | Max | Konfigurierbare Parameter | C/C++ (Flat-C) Kernelement | MicroPython-Äquivalent | SRAM (AVR) |
| :--- | :--- | :---: | :---: | :--- | :--- | :--- | :---: |
| `data_struct` | **Einfaches `struct`** / Data Record (`struct`) | `L2` | 1 | `structName` (`SensorData`), `varName` (`measurement`) | `struct SensorData { unsigned long timestampMs; int16_t rawValue; bool valid; };` + Übergabe als `const SensorData*` | Schlanke `class SensorData` mit `__slots__ = ("timestamp_ms", "raw_value", "valid")` + Lernhinweis auf C-`struct`-Layout | 7 B |
| `ring_buffer` | **Ringpuffer (FIFO)** / Ring Buffer | `L3` | 1 | `name` (`rxRing`), `capacity` (4..32, Default 8) | `int16_t ...Buf[N]; uint8_t head, tail, count;` + `push()`/`pop()` mit `(idx + 1) % N`, 0 Heap-Allokation | Vorallokierte Liste `[0] * N` + `head`, `tail`, `count` + `push`/`pop` | `capacity * 2 + 3` B |
| `lookup_table` | **Lookup-Tabelle (LUT)** / Lookup Table | `L2` | 1 | `name` (`curveLut`), `values` (Default `0, 16, 64, 144, 255`) | `const uint8_t CURVE_LUT[] = { ... };` + sichere Index-Begrenzung (AVR-Hinweis auf `PROGMEM` / `pgm_read_byte()` bei großen Tabellen) | Unveränderliches `tuple` (`CURVE_LUT = (0, 16, ...)`) + Index-Clamp | `N` B (bzw. 0 B mit `PROGMEM`) |

#### 5. Signale & Regelung (`signal`)

| ID | Name (DE / EN) | Stufe | Max | Konfigurierbare Parameter | C/C++ (Flat-C) Kernelement | MicroPython-Äquivalent | SRAM (AVR) |
| :--- | :--- | :---: | :---: | :--- | :--- | :--- | :---: |
| `map_clamp` | **Begrenzung & Skalierung** / Clamp & Scale | `L1` | 1 | `inMin`/`inMax` (AVR: `0..1023`, ESP32: `0..4095`), `outMin`/`outMax` (`0..100`) | Reine Hilfsfunktionen `clampInt()` & `scaleLinear()` mit Überlauf- (`int32_t`) & Div-by-Zero-Schutz | `clamp_val()` & `scale_linear()` | 0 B |
| `moving_average` | **Gleitender Mittelwert** / Moving Average Filter | `L2` | 1 | `name` (`sensorAvg`), `windowSize` (4 / 8 / 16, Default 8) | `int16_t ...Buf[N]; int32_t ...Sum; uint8_t ...Idx, ...Count;` — O(1)-Fenster-Update (`sum -= old; sum += raw;`) | Festes Fenster-Array `[0] * N` + laufende Summe | `N * 2 + 6` B |
| `hysteresis` | **Schwellwert mit Hysterese** / Hysteresis Comparator | `L2` | 1 | `name` (`alarm`), `highTh` (`600`), `lowTh` (`550`) | `const int16_t ..._HIGH_TH`, `..._LOW_TH`, `bool ...Active = false;` — schaltet erst über `HIGH` ein und erst unter `LOW` aus | `..._HIGH_TH`, `..._LOW_TH`, `..._active = False` | 1 B |
| `slew_ramp` | **Software-Rampe / Sanftanlauf** / Slew-Rate Ramp | `L2` | 1 | `name` (`outputRamp`), `stepSize` (`5`), `intervalMs` (`20`) | `int16_t current`, `target` + getaktete Annäherung `±MAX_STEP` pro Intervall ohne Sprünge | `current`, `target` + `ticks_diff`-getaktete Annäherung | 8 B |

#### 6. Ausgabe, Diagnose & Sicherheit (`output_safety`)

| ID | Name (DE / EN) | Stufe | Max | Konfigurierbare Parameter | C/C++ (Flat-C) Kernelement | MicroPython-Äquivalent | SRAM (AVR) |
| :--- | :--- | :---: | :---: | :--- | :--- | :--- | :---: |
| `telemetry` | **Telemetrie & Plotter-Takt** / Telemetry & Plotter Tick | `L1` | 1 | `intervalMs` (`250`), `format` (`plotter` / `log`) | Getaktete Ausgabe ohne Bus-Überflutung: Plotter (`val1:123,val2:456`) direkt für den Device-Workspace-Plotter oder Text-Log | `ticks_diff`-gedrosseltes `print(f"val1:{v1},val2:{v2}")` oder Text-Log | 4 B |
| `status_codes` | **Fehler- & Statuscodes** / Procedural Status Codes | `L2` | 1 | `codes` (`OK, TIMEOUT, RANGE, BUS`) | Bewusst **`#define ERR_OK 0`**, `#define ERR_TIMEOUT 1`, … + `uint8_t lastError = ERR_OK;` + Prüf-Muster `if (err != ERR_OK)` | `ERR_OK = 0`, `ERR_TIMEOUT = 1`, … + `last_error = ERR_OK` | 1 B |
| `safety_guard` | **Sicherheits-Freigabe (Guard)** / Safety Interlock Guard | `L2` | 1 | `varName` (`outputArmed`), `timeoutMs` (`0` = aus, oder `5000`) | Fail-Safe-Gate (`bool outputArmed = false;`) + optionaler Auto-Timeout (Totmann-Schalter) vor kritischen Aktoren/Ausgaben | `output_armed = False` + optionaler `ticks_diff`-Timeout | 1–5 B |

---

### 4.2 Schicht 2 — Dynamische Hardware-Kontext-Muster (`hw_context`)

Erscheinen nur, wenn Board, Profil und Hardware exakt passen:

| ID | Sichtbarkeits-Bedingung | Stufe | Zweck |
| :--- | :--- | :---: | :--- |
| `kcomp_btn_callbacks` | `profile === 'kcomp-avr'` **und** (`onboard_start` oder `onboard_select` aktiv) | `L1` | Callback-Anbindung an `kcomp_button_start.h` / `kcomp_button_select.h` (`attachButton*Click`) |
| `kcomp_oled_grid` | `profile === 'kcomp-avr'` **und** `onboard_oled` aktiv | `L2` | Zellen-Raster mit `kcomp_oled_grid.h` (Full & Paged Mode) |
| `joy_4way` | `profile === 'kcomp-avr'` **und** `onboard_joystick` aktiv | `L1` | 4-Wege-Richtungserkennung mit Totzone & Rückstell-Sperre |
| `ir_switch` | `profile === 'kcomp-avr'` **und** Modul `ir-rx` platziert | `L2` | NEC-Fernbedienungs-Dispatcher (`isIRAvailable()` / `getIRCommand()`) |
| `battery_monitor` | Spannungsteiler von einer Batterie zu einem Analog-Pin in der Schaltung, in allen Profilen | `L2` | Misst die Batterie einmal pro Sekunde und warnt am OLED, sonst am Serial Monitor (`#185`, [`BATTERY_POWER_CONCEPT.md`](./BATTERY_POWER_CONCEPT.md) §6.2) |

> **Was entfällt bewusst:** `edge_debounce` (ersetzt durch `pin_interrupt`), `motor_seq` (verallgemeinert zu `step_seq`), `hid_guard` (verallgemeinert zu `safety_guard`), `debug_tick` (aufgewertet zu `telemetry`).  
> **Harter Schnitt ohne Alt-Mapping:** Bestehende veraltete Block-IDs werden beim Laden defensiv verworfen statt stillschweigend gemappt — keine Legacy-Altlasten im Codebase-Vertrag.

---

## 5. Kompositions-Architektur: Heute orthogonal, morgen explizit verknüpfbar

### 5.1 Grundsatz für Welle 1: Null versteckte Magie
Die bisherige implizite Kopplung in `block-emitter.ts` (Timer 1 wandert heimlich in `STATE_1` der FSM; `splash`-Oneshot schaltet heimlich `gameState`; `hid_guard` injiziert heimlich `kcomp_button_start.h`) wird **vollständig entfernt**.

Stattdessen gilt im UI und im generierten Code:
1. **Streng orthogonal & deterministisch:** Jedes aktive Struktur-Muster emittiert seine Zeilen ausschließlich in fest definierte **Phasen-Slots**.
2. **Klare Zuordnung:** Jede emittierte Zeile trägt die `blockId` ihres Eigentümers → das Hover-Spotlight im Code-Tab zeigt Schülern 1:1, welche Zeilen zu welchem Muster gehören.
3. **Lesbare Kombinations-Hinweise (nur bei `Hints = AN`):** Wenn zwei häufig kombinierte Muster gleichzeitig aktiv sind (z. B. `fsm` + `timer` oder `pin_interrupt` + `safety_guard`), gibt der Emitter höchstens einen kurzen `// Tipp:`-Kommentar aus, *wie* der Schüler beide selbst verbindet — **ohne** stillschweigend Code ineinander zu verschachteln.

### 5.2 Phasen-Slot-Modell (Vorbereitung für spätere Komposition & `ProgramIR`)

Jeder Muster-Emitter liefert ein typisiertes, reines **`PatternContribution`**-Objekt statt direkt in mutable Arrays zu schreiben:

```ts
export type PatternCategory =
  | 'structure'
  | 'timing'
  | 'input'
  | 'data'
  | 'signal'
  | 'output_safety'
  | 'hw_context';

export type PatternTier = 'L1' | 'L2' | 'L3';

export interface PatternContribution {
  blockId: string;
  includes: SketchLine[];      // #include / import
  defines: SketchLine[];       // #define Konstanten, Statuscodes, FSM-Zustände
  types: SketchLine[];         // struct-Definitionen (C/C++) bzw. Datenklassen (Python)
  globals: SketchLine[];       // Zustands-, Timer-, Puffer-, volatile-Variablen
  isr: SketchLine[];           // Kurze Interrupt-Handler (mit IRAM_ATTR auf ESP32)
  helpers: SketchLine[];       // Reine Hilfsfunktionen (clamp, movingAvg, ringPush/Pop, ...)
  setup: SketchLine[];         // Einmalige Initialisierung (attachInterrupt, Startzeiten, ...)
  service: SketchLine[];       // Driver-Service-Calls (nur hw_context, z. B. updateButtonStart)
  input: SketchLine[];         // EVA Phase 1: Eingabe / Interrupt-Flag-Auswertung / Parser
  logic: SketchLine[];         // EVA Phase 2: Filter / Hysterese / FSM / Timer / Guard
  output: SketchLine[];        // EVA Phase 3: Telemetrie / Plotter / Display-Ausgabe
  /** Vorbereitet für spätere explizite Komposition & v0.5.0 ProgramIR */
  exports?: PatternSymbolRef[];
  hooks?: PatternCompositionHook[];
}
```

**Warum diese Slot-Trennung entscheidend ist:**
- **Saubere C-Reihenfolge garantiert:** `includes → defines → types (struct) → globals (volatile/state) → isr → helpers → EVA/setup → loop` — auch wenn Schüler `data_struct`, `ring_buffer`, `pin_interrupt`, `fsm` und `eva` wild kombinieren, bleibt der Code **immer** ohne Vorwärtsdeklarations-Fehler kompilierbar!
- **Kompositions-bereit ohne UI-Ballast:** `exports` (z. B. *„dieses Muster liefert `bool irqTriggered`“*) und `hooks` (z. B. *„optional ausführbar in Slot `fsm.state[ACTIVE]` oder geschützt durch `safety_guard`“*) liegen sauber im Vertrag bereit, werden aber in Welle 1 im UI noch nicht exponiert.
- **1:1-Brücke zu `ProgramIR` (`kcomp-ir/1`):** Die Slots `includes`, `defines`, `types`, `globals`, `isr`, `helpers`, `setup`, `input/logic/output` lassen sich in `v0.5.0` direkt auf erweiterte `ProgramIR`-Knoten abbilden (`IrStructDecl`, `IrIsrDecl`, `IrSwitchStmt`, `IrIntervalStmt`), sodass derselbe Muster-Katalog als **Start-Vorlage für Blockly + CodeMirror 6** dient.

---

## 6. Didaktisches Guide-Design (`block-guide.ts`)

Das Info-Popup pro Struktur-Muster wird von einer statischen C++-Erklärung zu einem kompakten, **sprach-adaptiven Lernblatt** weiterentwickelt:

1. **Kopf & Metadaten-Badges:**
   - Kategorie-Badge · Lernstufe (`L1` / `L2` / `L3`) · geschätzter **SRAM-Bedarf** (nur auf ressourcenkritischen Zielen bzw. immer transparent in Bytes) · aktives Zielprofil (`Flat-C` / `C++` / `MicroPython`) · `Non-Blocking`-Badge.
2. **Inkscape-freies SVG-Konzeptdiagramm** (Dark & Light Mode, strikt ohne `<filter>`).
3. **Wie es funktioniert** *(2–3 knappe, präzise Sätze — kein Lehrbuch-Roman)*.
4. **Anti-Pattern vs. Muster („Warum so und nicht anders?“):**
   - Kompakte Zwei-Spalten-Gegenüberstellung in der **aktuell aktiven Zielsprache** (C/C++ oder MicroPython):
     - *Beispiel `timer`:* ❌ `delay(500);` (blockiert Taster & Sensoren) vs. ✅ `if (millis() - last >= 500)`
     - *Beispiel `pin_interrupt`:* ❌ `Serial.println()` in der ISR vs. ✅ `volatile bool flag = true;` + Verarbeitung im `loop()`
     - *Beispiel `line_parser`:* ❌ `String msg += c;` (Heap-Fragmentierung) vs. ✅ `char rxBuf[32];`
     - *Beispiel `hysteresis`:* ❌ `if (val > 600)` (Ausgang flattert bei Rauschen) vs. ✅ getrennte `HIGH_TH` / `LOW_TH`
     - *Beispiel `moving_average`:* ❌ Ein einzelner Ausreißer triggert Alarm vs. ✅ laufender Mittelwert über Fenster `N`
5. **Sprach-adaptive Code-Vorschau:**
   - Zeigt das konkrete Kern-Snippet automatisch in **C/C++** (`highlightCppCode`) oder **MicroPython** (`highlightPythonCode`) passend zum aktuell gewählten `codeProfile` — inklusive kurzem 1-Satz-Hinweis bei Datenstrukturen (`struct` / `lookup_table` / `ring_buffer`), wie sich C-Speichermodell und MicroPython unterscheiden.
6. **Typische Einsatzbereiche & Praxis-Tipps** *(bewusst **ohne** „Selbst-meistern“-Challenges, damit das Popup fokussiert und schnell erfassbar bleibt)*.

---

## 7. Technische Architektur, Wartbarkeit & Qualitäts-Garantien

Damit das System auch bei 25+ Mustern, weiteren Boards (z. B. `kcomp-esp32-s3`), weiteren Zielsprachen (`bare-metal` C, `avr-asm`) und dem Übergang zu `v0.5.0` (`ProgramIR` + Blockly + CodeMirror 6) **wartbar, fehlerfrei und ohne „Shotgun Surgery“** bleibt, gelten sechs verbindliche Architektur-Prinzipien:

### 7.1 Kein verstreutes `if/else` — Typisierte Registry + Compile-Time-Vollständigkeit
- Alle kanonischen Muster-IDs bilden einen strikten Union-Typ **`PatternId`** (`src/types/patterns.ts`).
- Statt `if (blk.type === ...)` über 6 verschiedene Dateien zu verteilen, wird jedes Muster über eine deklarative **`PatternSpec`**-Definition beschrieben und per `satisfies Record<PatternId, ...>` an die Sprach-Emitter (`cpp`, `python`) und Diagramm-Renderer gebunden.
- **Konsequenz:** Wer künftig ein neues Muster ergänzt, wird bereits beim Typecheck (`npm run typecheck`) und in den Contract-Tests darauf hingewiesen, falls C++-Emitter, MicroPython-Emitter, SRAM-Formel, SVG-Diagramm oder i18n-Keys fehlen.

### 7.2 100 % Reiner Domain-Kern — Null Abhängigkeit vom globalen `state`-Singleton
- Die bisherige Kopplung in `src/core/code-blocks.ts` (direkter Zugriff auf globales `state.active`, `state.onboard`, `state.oledPaged`) wird vollständig abgelöst.
- Jede Logik-Funktion (`isAvailable`, `isRecommended`, `validate`, `resolveDefaults`, `estimateSram`, `emit`) ist eine **reine Funktion** über einen unveränderlichen **`PatternEvalContext`**:
  ```ts
  export interface PatternEvalContext {
    readonly board: BoardProfile;
    readonly codeProfile: CodeProfileId;
    readonly language: CodeLanguage;
    readonly activeCompIds: ReadonlySet<string>;
    readonly activeOnboardIds: ReadonlySet<string>;
    readonly oledPaged: boolean;
    readonly existingInstances: ReadonlyArray<CodeBlockInstance>;
    readonly driverPack?: DriverPack | null;
  }
  ```
- **Konsequenz:** Deterministisch testbar für beliebige `(Board × CodeProfile × Hardware)`-Kombinationen und direkt vorbereitet für Multi-Node-Projekte (`document.nodes[]`).

### 7.3 Single Source of Truth für Konfiguration & Validierung (`normalizePatternConfig`)
- Bisher wurden Grenzen wie `clampInt(cfg.cols, 2, 16, 3)` 5-fach dupliziert (Catalog, SRAM, C++-Emitter, Python-Emitter, UI-Editor).
- Künftig deklariert jedes Muster sein **`configSchema`** (`text`, `number`, `select`, `checkbox`, `list` inkl. `min`/`max`/`step` und optional board-abhängiger Defaults wie AVR `0..1023` vs. ESP32 `0..4095` oder Interrupt-Pins `D2`/`D3` vs. ESP32-GPIO) an genau **einer** Stelle.
- Eine zentrale Funktion **`normalizePatternConfig(spec, rawConfig, ctx)`** liefert immer ein vollständig validiertes, typisiertes Config-Objekt. UI-Formular-Renderer, Chip-Zusammenfassung, SRAM-Schätzer und alle Sprach-Emitter arbeiten ausschließlich auf diesem normalisierten Objekt.

### 7.4 Deterministischer Symbol-Allokator (`PatternNameScope`) gegen Namenskollisionen
- Wenn Schüler mehrere Muster frei kombinieren (z. B. `ring_buffer` + `line_parser` oder mehrere `timer` + `pin_interrupt` + `moving_average`), sorgt ein gemeinsamer **`PatternNameScope`** im Emissions-Durchlauf für eindeutige Bezeichner (`claimVar`, `claimMacro`, `claimFn`, `claimType`).
- **Konsequenz:** Keine doppelten C-Variablen, `#define`-Kollisionen oder überschriebenen Funktionsnamen — unabhängig davon, welche Muster oder eigenen Namen der Nutzer wählt.

### 7.5 Code-Snippets getrennt von i18n-Dateien (Zero Drift & Token-Effizienz)
- Sprach-adaptive Code-Vorschauen und Anti-Pattern-Codebeispiele liegen **nicht** dreifach kopiert in `src/i18n/{en,de,sq}.ts`, sondern zentral und sprachgetrennt (C/C++ & MicroPython) in einem eigenen Datenmodul (`src/core/patterns/guide-snippets.ts`).
- In `en.ts` / `de.ts` / `sq.ts` (gepflegt via `node scripts/i18n-tool.mjs`, geprüft durch `npm run i18n:check`) stehen ausschließlich die kurzen Prosatexte (Name, Kurzbeschreibung, Erklärung, Anti-Pattern-Begründung, Tipps). Das hält die i18n-Dateien schlank und verhindert veralteten Code in Übersetzungen.

### 7.6 Strikte Modul-Struktur, LOC-Budget & 3-stufiges Test-Gate
Alle neuen Dateien kompilieren unter `strict: true` (`tsconfig.json`), 100 % DOM-frei im Core, mit klaren Einzeldurchmessern deutlich unter dem `AGENTS.md`-Budget (< 350 LOC pro Datei) und ohne neue npm-Abhängigkeiten:

```text
src/
├── types/
│   └── patterns.ts                      # PatternId, PatternSpec, PatternEvalContext, PatternContribution
├── core/
│   └── patterns/                        # 100 % DOM-frei, zero global state
│       ├── index.ts                     # Schlanker Barrel-Export
│       ├── validators.ts                # Pure Sanitizer & PatternNameScope
│       ├── config-normalizer.ts         # Generischer Config-Normalisierer aus PatternSpec.configSchema
│       ├── registry.ts                  # Zentrale PatternRegistry (Lookup, Filter, SRAM, Availability)
│       ├── defs-core.ts                 # Deklarative PatternSpecs: structure, timing, input, data
│       ├── defs-signal-safety.ts        # Deklarative PatternSpecs: signal, output_safety
│       ├── defs-hw-context.ts           # Deklarative PatternSpecs: hw_context (4 Muster)
│       └── guide-snippets.ts            # Sprach-adaptive Muster- & Anti-Pattern-Codebeispiele (C++ / Python)
│   └── codegen/
│       └── patterns/                    # Sprach-spezifische Emitter + gemeinsamer Slot-Assembler
│           ├── assembler.ts             # Deterministisches Zusammenführen von PatternContribution[]
│           ├── cpp/
│           │   ├── index.ts             # Record<PatternId, CppPatternEmitter> (compile-time exhaustive)
│           │   ├── structure-timing.ts
│           │   ├── input-data.ts
│           │   ├── signal-safety.ts
│           │   └── hw-context.ts
│           └── python/
│               ├── index.ts             # Record<PatternId, PyPatternEmitter> (compile-time exhaustive)
│               ├── structure-timing.ts
│               ├── input-data.ts
│               ├── signal-safety.ts
│               └── hw-context.ts
└── ui/
    ├── code-blocks-panel.ts             # Deklarativer Formular-Renderer aus configSchema + Spotlight
    └── patterns/
        ├── guide-modal.ts               # Übersicht (Stufen-Filter/Gruppierung) + Detail-Lernblatt
        ├── diagram-primitives.ts        # Wiederverwendbare Inkscape-sichere SVG-Bausteine (0 <filter>)
        ├── diagrams-core.ts             # SVG-Diagramme für structure, timing, input, data
        └── diagrams-signal-hw.ts        # SVG-Diagramme für signal, output_safety, hw_context
```

**Automatisiertes 3-Stufen-Test-Gate (`src/__tests__/patterns-contract.test.ts`):**
1. **Vollständigkeits- & Hygiene-Gate:** Verifiziert automatisch für jede `PatternId`: gültiges `configSchema`, nicht-negative SRAM-Formel, C++- & MicroPython-Emitter vorhanden, SVG-Diagramm vorhanden und frei von `<filter>`, EN/DE/SQ-i18n-Vollständigkeit, null „Arduino“-/„SPI“-Vorkommen.
2. **Kombinatorik- & Kollisions-Gate:** Emittiert alle 19 universellen Muster **gleichzeitig** (sowie gezielte Mehrfach-Instanzen wie 3× `timer` + 2× `pin_interrupt` + 2× `oneshot`) für `kcomp-v2` (`kcomp-avr`), `esp32-s3-devkit` (`generic-scaffold`) und `esp32-s3-devkit` (`micropython-esp32`) und prüft: eindeutige Symbole, gültige C-Deklarationsreihenfolge (`includes → defines → types → globals → isr → helpers → setup → loop`), vollständige Python-`global`-Deklarationen, striktes Ausblenden von `hw_context` auf ESP32-S3.
3. **Echte Toolchain-Prüfung (bei Meilenstein-Abnahme):** Syntax-Validierung der generierten MicroPython-Kombinationen (`py_compile`/AST) sowie echte Kompilierung kombinierter C++-Sketches gegen den lokalen Docker-Compile-Service (`kcomp:avr:kcomp_v2` & `esp32:esp32`).

---

## 8. Vorgeschlagene Umsetzungs-Meilensteine (Inkrementell & Testbar)

Jeder Meilenstein bleibt eigenständig lauffähig, passierbar durch `npm run check` (`check:arch` + `test:all` + `build`) und durch deterministische Vitest-Tests abgesichert:

### Meilenstein P1 — Architektur-Fundament, Registry & Bereinigung
- Aufbau der strikten Verträge (`src/types/patterns.ts`), `PatternEvalContext`, `PatternNameScope`, `config-normalizer.ts`, `PatternContribution`-Assembler und des deklarativen Formular-Renderers in `code-blocks-panel.ts`.
- Harter Schnitt auf kanonische `PatternId`s & 6+1 Kategorien (`structure`, `timing`, `input`, `data`, `signal`, `output_safety`, `hw_context`) inkl. `tier` (`L1`/`L2`/`L3`).
- Entfernen aller versteckten Kopplungs-Magie und globalen `state`-Zugriffe im Pattern-Kern; saubere Board-/Profil-Filterung für `hw_context`.
- Migration der Bestandsmuster in die neue modulare Struktur (`eva`, `toggle`, `fsm` neutral mit `#define`, `step_seq`, `timer`, `oneshot`, `char_parser`, `telemetry` mit Plotter/Log-Modus, `safety_guard`, 4 `hw_context`-Muster).
- Einführung von `src/__tests__/patterns-contract.test.ts` (Stufen 1 & 2).

### Meilenstein P2 — Neue Prozedurale & Embedded-Muster (C/C++ & MicroPython)
- Implementierung der 10 neuen universellen Struktur-Muster in C/C++ und idiomatischem MicroPython (strikte Datei-Aufteilung < 350 LOC):
  - **Eingabe & Protokolle:** `pin_interrupt` (AVR `D2`/`D3` + `volatile` + atomares 16-Bit-Lesen; ESP32 `IRAM_ATTR`; MicroPython `Pin.irq`), `line_parser` (fester Puffer ohne Heap)
  - **Datenstrukturen:** `data_struct`, `ring_buffer`, `lookup_table`
  - **Signale & Regelung:** `map_clamp`, `moving_average`, `hysteresis`, `slew_ramp`
  - **Diagnose:** `status_codes`
- Kombinatorik- & Echt-Toolchain-Abnahme (alle 19 Kern-Muster kombiniert in C++ über Docker-Compile-Service & in MicroPython via Syntax-Check).

### Meilenstein P3 — Sprach-adaptiver Guide, Anti-Patterns, Stufen-Filter & i18n (EN/DE/SQ)
- Modularer Guide (`src/ui/patterns/guide-modal.ts` + SVG-Primitives): 6 Kern-Kategorien + bedingte `hw_context`-Sektion, Filter `Alle / L1 / L2 / L3` und Gruppierung (`Kategorie` / `Lernstufe`).
- Sprach-adaptive Vorschau (`C/C++` ↔ `MicroPython`) aus `guide-snippets.ts` + **Anti-Pattern vs. Muster**-Box + Inkscape-sichere SVG-Diagramme für alle 24 Muster.
- Vollständige Übersetzungspflege (EN/DE/SQ) inkl. Umbenennung im UI auf **Struktur-Muster** / **Structure Patterns** + `npm run i18n:check`.

### Meilenstein P4 — Brücke zu `v0.5.0` Program Workspace (`ProgramIR` `kcomp-ir/1`)
- Erweiterung von `src/services/program-ir.ts` um die fehlenden prozeduralen Knoten (`IrDefineDecl`, `IrStructDecl`, `IrIsrDecl`, `IrSwitchStmt`).
- Deterministischer Konverter `patternContributionsToProgramIR(...)`, sodass ausgewählte Struktur-Muster beim Wechsel in den `v0.5.0` Program Workspace nahtlos als bearbeitbarer CodeMirror-6- und Blockly-Startzustand übernommen werden.
