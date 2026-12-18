# K-Comp Configurator — Architektur- & Produktkonzept: 2-Layer Plug-In Shield PCB Editor (`v0.5.0`)

> **Status:** Archiviert — umgesetzt in `v0.5.0` (siehe [`ROADMAP.md`](../ROADMAP.md)). Die gültige Kurzfassung der Circuit-/Shield-Architektur steht in [`ARCHITECTURE.md`](../ARCHITECTURE.md) §3.D. Ursprünglich: verbindliches Architektur- & Produktkonzept (Entscheidungen `1A–8A`).
> **Ziel-Milestone:** `v0.5.0` (bewusst **vor** Program Workspace `v0.6.0`, mit stabilen Extension Seams für Browser-Emulator & 3D-Gehäuse-Integration in `v0.7.0+`)
> **Verwandte Dokumente:** [`AGENTS.md`](../../AGENTS.md) · [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md) · [`docs/ARCHITECTURE_TARGET.md`](./ARCHITECTURE_TARGET.md) · [`docs/ROADMAP.md`](../ROADMAP.md) · [`docs/BACKLOG.md`](../BACKLOG.md)

---

## 1. Verbindliches Entscheidungsregister (`1A–8A`)

Alle zentralen Architektur- und Produktentscheidungen für `v0.5.0` sind verbindlich festgelegt:

| # | Entscheidungsthema | Verbindliche Festlegung |
| :--- | :--- | :--- |
| **1A** | **Polygon-Clipping & Offsetting** (Copper Pours, Thermal Reliefs, CNC-Isolation) | **`clipper2-ts`** (~25 KB gzip, BSL-1.0, native Integer-Arithmetik passend zu `IntUm`), **strikt lazy-loaded** im Shield-Chunk (0 KB Overhead im Hardware Workbench). |
| **2A** | **Standard-Shield-Geometrie je Board** | Board-spezifische `shieldPresets[]` in `src/boards/<id>/board.json`: für **K-Comp V2** Standard = *Compact-Header-Shield* (OLED, Joystick, USB-B, Poti & Taster bleiben frei!) + optional *Full-Shield mit Cutouts*; für **ESP32-S3 DevKitC-1** Standard = *Wing/Carrier-Baseboard* (ESP32 steckt mittig in Buchsenleisten, Bauteile auf Seitenflügeln). |
| **3A** | **Fertigungs-Profile in `v0.5.0`** | Beide `DesignRules`-Presets ab Tag 1: **`fab-standard-2layer`** (JLCPCB / PCBWay / Aisler) **und** **`lab-cnc-mill`** (Labor-Isolationsfräse). Export liefert Gerber RS-274X + Excellon (PTH/NPTH) + BOM/CPL + iBOM + einfaches **Isolations-SVG** (keine maschinenspezifischen G-Code-Dialekte in v1). |
| **4A** | **`#cfg=` Share-Links & Persistenz** | Abgeleitete Copper-Pour-Polygone werden **nie** serialisiert (deterministisch neu berechnet). Automatischer URL-Größenwächter (~6 KB Base64URL nach `deflate-raw`): normale Unterrichts-Shields passen komplett in `#cfg=`; darüber klare Auswahl zwischen `.kcomp.json` (vollständig) oder `#cfg=` ohne Routing-Geometrie. |
| **5A** | **Timing von DC-Multimeter & Auto-Schaltplan** | Datenmodell (`electricalParams`, typisierte `electricalRole`, Single-Graph) verbindlich ab `v0.5.0-a`; interaktives **Virtuelles Multimeter** & **Auto-Schaltplan** als abschließendes Paket `v0.5.0-e` (bzw. Fast-Follow `v0.5.1`) nach realer Labor-Erprobung von `v0.5.0-a..d`. |
| **6A** | **KiCad-Export (`.kicad_pcb`)** | Leichtgewichtiger, zero-dependency S-Expression-Exporter (~300 LOC pure TS) in `v0.5.0-e` als „Zero-Lock-In / Escape Hatch“ für Fortgeschrittene und unabhängige Verifikation. |
| **7A** | **Mechanische Board-Verifikation** | Exakte Header-, Loch- und Höhen-Keep-Out-Daten für `kcomp-v2` und `esp32-s3-devkit` werden **vor `v0.5.0-a`** aus den realen CAD-/KiCad-Quellen verifiziert + **kalibrierter 1:1-Papier-Steckproben-Druck** als Pflicht-Feature vor Fertigung/Bestellung. |
| **8A** | **3D- & Gehäuse-Vorbereitung (`MechanicalAssemblyIR`)** | Schlanke Felder `body3d` und `enclosureFeatures` werden ab `v0.5.0-a` verbindlich in allen v1-Core-Footprints und den Basisboards gepflegt — sofort genutzt für 2.5D-Steckprobe & Z-Kollisionsprüfung, und später nahtlose Eingabe für den parametrischen 3D-Gehäuse-Generator (`v0.7.0+`). |

---

## 2. Leitplanken & Pädagogische Differenzierung

### 2.1 Nicht verhandelbare Guardrails (`AGENTS.md`)
- **100 % client-seitig & serverless im Browser** (kein Account, keine Cloud-Pflicht; Fertigungs-ZIP entsteht vollständig lokal).
- **Strict TypeScript (`strict: true`)**, **100 % DOM-freier Domain Core (`src/core/shield/`)**, **0 Zyklen**, **SPDX-Header**, **450 Soft / 550 Hard LOC** je Runtime-Datei, verifiziert durch `npm run check`.
- **0 KB Bundle-Overhead für den Hardware Workbench:** Der gesamte Shield-Workspace und die schwere PCB-Engine werden ausschließlich per dynamischem `import()` geladen und durch eine eigene Sub-Boundary-Regel in `scripts/check-boundaries.mjs` isoliert.
- **Hygiene & Barrierefreiheit:** Schulneutral, keine verbotenen Vendor-/Bus-Begriffe in UI/Guides/Sketches/SVGs, Inkscape-sichere SVGs ohne `<filter>`, EN/DE/SQ i18n-Parität, Dark & WCAG-AA Light Mode, voll nutzbar auf kompakten **1024-px-Laptops**.

### 2.2 Sechs differenzierende Produkt-Säulen (Kein abgespecktes KiCad)
1. **Intent-First „Circuit Patterns“ (Opt-In Scaffolding):** Parametrisierte, physik-berechnete Schaltungsbausteine (*Status-LED mit E24-Rechner*, *N-MOSFET Low-Side-Leistungsstufe*, *ADC-Spannungsteiler*, *Entprellter Taster*, *I²C-Bus-Abgang*, *Versorgungs-/Schutzstufe*). Transparente Berechnungsformeln für `Beginner`, verschiebbare Einzelteile mit Regel-Wächter für `Intermediate`, **1-Klick-„In Einzelbauteile auflösen“** + freies Layout für `Professional`.
2. **Bidirektionale „Logical Signal“-Synthese:** Diskrete Schaltungen erzeugen typisierte `ShieldLogicalSignal`s (`digital-input`, `digital-output`, `pwm-output`, `pwm-power-stage`, `scaled-analog-input`, `i2c-bus-tap`), die automatisch zurück in `ElectricalNetlist`, **Codegen** (inkl. exakter Spannungsteiler-Skalierung), **Hardware-Constraint-Regeln** (DIP-Schalter, Strapping-Pins, Timer, USB-Strombudget) und den **Layer-0-Selbsttest (`@KTEST` / `selftest.py`)** fließen.
3. **Live-Physik direkt auf der Platine:**
   - **IPC-2221 Stromdichte- & Erwärmungs-Overlay** (1 oz / 2 oz Kupfer, `ΔT = 10 K`) mit 1-Klick-Breitenkorrektur.
   - **2.5D X-Ray Stack-Up & Steckproben-Schutz:** Basisboard transparent im Hintergrund, geometrisch verriegelte Basisboard-Header (spiegelverkehrte Stiftleisten ausgeschlossen) und echte Z-Höhen-Kollisionsprüfung.
   - **Virtuelles Multimeter (`v0.5.0-e`):** Interaktive DC-/Logik-Vorschau direkt auf den Netzen ohne physische Hardware.
4. **„Graduate from Breadboard to Shield“:** 1-Klick-Assistent übernimmt bereits verdrahtete `catalog/modules/<id>/`-Module pro Modul als *Steckplatz/Breakout aufs Shield (`socket-on-shield`)*, *Kabelabgang via JST/Header/Schraubklemme (`cable-breakout`)* oder *diskrete Ersatzschaltung (`replace-with-discrete`)*.
5. **Single-Graph-Datenmodell (0 % Sync-Drift):** Eine einzige kanonische Wahrheit (`ShieldDocument`) speist synchron 2-Layer-Layout, interaktive Bestückungs-/Löthilfe (iBOM) und die abgeleitete Auto-Schaltplan-Ansicht (`v0.5.0-e`).
6. **Unterrichts- & Fertigungs-Workflow:** Fertigungs-Profile (`fab-standard-2layer` & `lab-cnc-mill`), kalibrierter **1:1-Papier-Steckproben-Druck**, didaktischer **Pre-Flight-Coach** mit 1-Klick-Fixes statt kryptischer CAD-Codes, sowie optionaler **Vektor-QR-Code** (`#cfg=`) im Silkscreen.

---

## 3. End-to-End Use Cases (Unterrichts- & Labor-Praxis)

Die folgenden zwei Szenarien illustrieren, wie Hardware Workbench, Shield Editor, Codegen, `@KTEST` und die späteren `v0.7.0+`-Erweiterungen nahtlos ineinandergreifen.

### Use Case 1: „Temperaturgeregelter 12-V-Lüfter“ auf K-Comp V2 *(Beginner → Intermediate · Labor-CNC oder JLCPCB)*

> **Lernziel:** Vom Steckbrett-Prototyp zu einer eigenen, gelöteten und softwareseitig selbstgetesteten Leistungsplatine — ohne dass OLED, Joystick oder Taster des K-Comp V2 verdeckt werden.

```mermaid
sequenceDiagram
  actor S as Lernende/r
  participant HW as Hardware Workbench
  participant SH as Shield Editor (lazy)
  participant RL as Hardware Rules & Netlist
  participant DEV as Device Workspace (@KTEST)

  S->>HW: Aktiviert Onboard-OLED + BMP280 (I2C H2)
  S->>SH: Öffnet Shield-Tab (Compact-Header-Shield Preset)
  SH-->>S: Basisboard X-Ray + gelockte Header (OLED/Joystick frei)
  S->>SH: Breadboard-Übernahme: BMP280 als 4-Pin-Sockel
  S->>SH: Pattern "N-MOSFET 12V/1.2A induktiv" an ~D9
  SH->>RL: Synchronisiert Shield-Pin-Claim (~D9)
  RL-->>SH: Warnung: ~D9 teilt DIP S1-6 mit Buzzer -> Quick-Fix: ~D10!
  S->>SH: Pattern "Status-LED (grün, 10 mA)" an D8 + "Taster" an D2
  S->>SH: Routet (45° + Vias + GND-Pour), prüft IPC-2221 & 2.5D X-Ray
  SH-->>S: 12V-Bahn zu schmal (0.3mm < 0.85mm) -> 1-Klick-Fix auf 1.0mm
  S->>SH: Druckt 1:1-Papier-Steckprobe -> Exportiert CNC-SVG / Gerber-ZIP + iBOM
  Note over S: Platine fräsen/fertigen, nach iBOM löten, auf K-Comp V2 stecken
  S->>DEV: Klickt "Self-Test flashen (@KTEST)"
  DEV-->>S: Prüft BMP280 (0x76), Taster SW1 (D2), LED (D8) & MOSFET-Impuls (D10)
```

1. **Start im Hardware Workbench:** Die Schülerin schaltet den Onboard-OLED ein und verdrahtet einen `BMP280` am I²C-Header `H2`.
2. **Wechsel in den Shield-Tab (lazy geladen):** Der Editor startet im **K-Comp-V2-`Compact-Header-Shield`-Preset (`2A`)**:
   - `HDR_DIGITAL_TOP` und `HDR_POWER_ANALOG` liegen exakt und unverrückbar an den verifizierten CAD-Koordinaten (`7A`).
   - Die X-Ray-Ansicht zeigt transparent, dass OLED, Joystick, USB-B, Potentiometer und START/SELECT-Taster außerhalb der Shield-Kontur frei bedienbar bleiben.
3. **Breadboard-Übernahme & Circuit Patterns:**
   - Der `BMP280` wird per 1 Klick als **4-Pin-I²C-Buchsenleiste** aufs Shield übernommen.
   - Über **„Schaltungsbaustein hinzufügen“** wählt die Schülerin **N-MOSFET Low-Side-Leistungsstufe** (`12 V`, `1.2 A`, induktive Last = ja). Bindet sie den Eingang an `~D9`, meldet die gekoppelte `onboard-conflict`-Regel sofort den DIP-`S1-6`-Konflikt mit dem Onboard-Buzzer und schlägt `~D10` vor. Das Pattern platziert automatisch Logic-Level-MOSFET (`TO-220`), Gate-R (`220 Ω`), Pull-Down (`10 kΩ`), **Freilaufdiode (`1N5819`)** und 2-Pin-`5.08 mm`-Schraubklemme.
   - Ergänzt werden **Status-LED** an `D8` (berechnet live `R = (5.0 V − 2.1 V) / 10 mA = 290 Ω → E24: 330 Ω`) und **Not-Aus-Taster** an `D2` (`Active-Low`, `10 kΩ` Pull-Up + `100 nF`).
4. **Routing, Live-Physik & Pre-Flight-Coach:**
   - Im Profil **`Labor-CNC`** (`0.60 mm` Trace / `0.45 mm` Clearance) oder **`Standard 2-Layer`** routet die Schülerin per 45°-Snap und Via-Taste `V`, aktiviert den GND-Copper-Pour mit Thermal Reliefs (`clipper2-ts`) und prüft das **IPC-2221-Overlay**: Die 12-V-Lastleitung leuchtet rot (`0.30 mm` reicht nicht für `1.2 A`) → **1-Klick-Fix** verbreitert das Netz auf `1.00 mm`.
   - Die **2.5D-Steckprobe** bestätigt 0 Kollisionen und zeigt die benötigte M3-Abstandshalterlänge an.
5. **Fertigung, Löten & Verifikation im Labor:**
   - Zuerst wird die **kalibrierte 1:1-Papier-Steckprobe** ausgedruckt, ausgeschnitten und testweise auf den K-Comp V2 gelegt.
   - Danach erzeugt 1 Klick das Fertigungs-ZIP (7 Gerber-Layer, PTH/NPTH Excellon, BOM, CPL, **interaktive iBOM-Löthilfe**, optionales Isolations-SVG) inkl. Silkscreen-QR-Code zum Projekt.
   - Nach dem Bestücken und Aufstecken startet im **Device Workspace** der automatisch erweiterte **`@KTEST` Shield-Selbsttest**: I²C-Scan bestätigt `BMP280 (0x76)`, ein interaktiver Prompt testet den gelöteten Taster `SW1 (D2)`, und ein Deadman-gesicherter Impulstest (START-Taste halten) prüft LED (`D8`) und Lüfter-MOSFET (`D10`).
   - Im **Code-Tab** sind `isShieldStopBtnPressed()`, `setShieldFanPwm(uint8_t)` und die BMP280-Initialisierung sofort einsatzbereit.

---

### Use Case 2: „Autarker 12-V-Akku- & Wetter-Telemetrie-Knoten“ auf ESP32-S3 DevKitC-1 *(Intermediate → Professional · inkl. Emulator- & 3D-Gehäuse-Ausblick)*

> **Lernziel:** 3.3-V-Schutzbeschaltung, HF-Antennen-Keep-Out, kalibrierte ADC-Spannungsmessung auf einer Carrier-Platine — mit sauberem Übergang zu KiCad, Browser-Emulator und 3D-Gehäuse.

1. **Wing/Carrier-Baseboard-Topologie (`2A`):**
   - Das Team wählt **ESP32-S3 DevKitC-1** (Profil `micropython-esp32` oder C++, Wi-Fi aktiv).
   - Da die 2×22 Stiftleisten des DevKits nach unten zeigen, startet der Shield Editor automatisch im **`Wing/Carrier-Baseboard`-Preset (`70 × 75 mm`)**: Das DevKit steckt mittig in zwei gelockten 22-Pin-Buchsenleisten; links und rechts bieten Flügel Platz für Klemmen, Spannungswandler und Schutzschaltung.
   - Die **2.4-GHz-Antennen-Sperrzone (`ANTENNA_KEEPOUT`)** ist automatisch für Kupfer (`F.Cu`/`B.Cu`) und Metall-Keep-Out gesperrt.
2. **Physik- & MCU-Regel-geführter Schaltungsentwurf:**
   - **Versorgungs- & Schutzstufe:** 2-Pin-Schraubklemme (`12-V-Akku`), Verpolungsschutz-Schottky, Sicherung, 5-V-Buck-Wandler-Sockel → `5V_L` + `100 µF` / `100 nF`.
   - **ADC-Spannungsteiler (`0..16.5 V → 0..3.3 V`):** Versucht das Team den Ausgang auf `GPIO14` zu legen, greift sofort die bestehende `adc2-wifi.ts`-Regel (*„GPIO14 ist ADC2 — bei aktivem Wi-Fi gesperrt! 1-Klick-Wechsel auf ADC1 `GPIO4`“*); bei `GPIO0`/`GPIO46` warnt `strapping.ts`. Das Pattern dimensioniert `R1 = 39 kΩ`, `R2 = 10 kΩ` (E24, `dividerRatio = 4.90`, Quellenimpedanz `< 8 kΩ`), fügt eine `3.3-V`-Schutz-Zenerdiode + `100 nF`-Filter hinzu und platziert **Test-Points (`TP_VBAT`, `TP_ADC`, `TP_GND`)** für Labor-Messungen.
   - **Externe Sensorik:** Ein `SHT31`/`BMP280` aus dem Hardware-Tab wird als **JST-XH-4-Pin-Kabelabgang** an der Nordkante platziert.
3. **Virtuelles Multimeter (`v0.5.0-e`), Codegen & KiCad-Escape-Hatch (`6A`):**
   - Im **Virtuellen Multimeter** prüft das Team vorab: *„Bei `V_batt = 12.6 V` liegen an `GPIO4` exakt `2.57 V` an (12-Bit-ADC ≈ `3190`).“*
   - Im generierten **MicroPython-** bzw. **C++-Code** erscheint automatisch die skalierte Messfunktion (`batt_v = (adc.read_uv() / 1_000_000.0) * 4.90`) sowie ein entsprechender Live-Volt-Check in `_kcomp_selftest.py`.
   - Für spätere Weiterentwicklung (z. B. 4-Layer-Redesign) exportiert 1 Klick eine saubere **`.kicad_pcb`**-Datei.
4. **Nahtloser Ausblick auf `v0.7.0+` (über die heute angelegten Extension Seams):**
   - **Browser-Emulator (Seam 1):** MicroPython-WASM liest direkt vom `GPIO4`-Knoten des Unified Electrical Graph, während der Lernende die virtuelle Akkuspannung (`11.0 V ↔ 14.4 V`) variiert und die Unterspannungs-Warnung live im Serial Plotter verfolgt.
   - **Parametrisches 3D-Gehäuse (Seam 2):** `MechanicalAssemblyIR` liefert automatisch alle Öffnungen (`side-port` USB-C Süd, `side-port` 5.08-mm-Schraubklemme West, JST-Sensor-Auslass Nord, 4× M3 `mount-boss`, `rf-keepout` dünne nichtmetallische Wand über der Antenne) an den künftigen OpenSCAD-/3MF-Generator.

---

## 4. System- & Layer-Architektur

### 4.1 Layer-Einbettung & Datenfluss

```mermaid
flowchart TD
  subgraph L1["Layer 1: Deklarative Verträge & Kataloge (DOM-frei)"]
    T["src/types/\nboard.ts · netlist.ts · project.ts · shield.ts"]
    B["src/boards/{id}/board.json\nBoardMechanicalSpec + shieldPresets + Body3D + Enclosure"]
    FP["catalog/footprints/\nFootprintDef (Pads + Electrical + Body3D + Enclosure)"]
    MOD["catalog/modules/{id}/module.json\nOptional shieldBridge + physicalMm"]
  end

  subgraph L2A["Layer 2a: Always-Loaded Core (0 KB Shield-Engine-Overhead)"]
    HW["src/core/hardware/\nPin-Allocator · 14 Rules · Resources"]
    NL["src/core/netlist.ts\nElectricalNetlist (+ Shield Sub-Nets & Signals)"]
    SB["src/core/shield-summary.ts (max 150 LOC)\nExtracts PinClaims, LogicalSignals, Current"]
    CG["src/core/codegen/ & selftest.ts\nUses ShieldLogicalSignal for C++/Py & @KTEST"]
  end

  subgraph L2B["Layer 2b: Lazy-Loaded Shield Engine (src/core/shield/, 100% DOM-frei)"]
    SG["Single-Graph Model & Command Engine"]
    PAT["Circuit Patterns Engine (Physics + E24 + Explode)"]
    PHY["IPC-2221 & DC/Logic Physics Solver"]
    DRC["ERC & Geometric DRC Engine"]
    POUR["Copper Pour & Thermal Relief Engine (clipper2-ts)"]
    RT["45° Interactive Router & Single-Net A* Assist"]
    EXP["Manufacturing Exporters\nGerber · Excellon · BOM/CPL · iBOM · CNC-SVG · Paper 1:1 · KiCad · ZIP"]
    ASM["MechanicalAssemblyIR Emitter\n(2.5D/3D Collision + Future Enclosure)"]
  end

  subgraph L3["Layer 3: Reaktiver State (DOM-frei)"]
    PS["src/store/projectStore\nDerivedWorkspace + appBus"]
  end

  subgraph L4["Layer 4: Workspaces & UI (Browser)"]
    HUI["Hardware Workbench (SVG)\n0 KB Shield Bundle"]
    DUI["Device Workspace\nFlash & @KTEST Shield Self-Test"]
    SUI["Lazy Shield Workspace (import())\nCanvas 2D · 2.5D X-Ray · Auto-Schematic · Pre-Flight Coach"]
  end

  subgraph EXT["Layer 5: Clean-Eject Extensions (v0.7.0+, strikt lazy)"]
    EMU["Browser MCU + Circuit Emulator\n(avr8js / MicroPython-WASM + MNA Co-Sim)"]
    ENC["Parametric 3D Enclosure Generator\n(OpenSCAD .scad / 3MF / STL / DXF)"]
  end

  T --> HW & NL & SB & SG
  B --> HW & NL & SG & ASM
  FP --> SG & PAT & DRC & ASM
  MOD --> NL & SG
  SB --> HW & NL
  NL --> CG & PS
  PS --> HUI & DUI & SUI
  SG --> PAT & PHY & DRC & POUR & RT & EXP & ASM
  SUI --> SG
  SUI -. "Commit Summary" .-> PS
  NL -. "Seam 1: Unified Electrical Graph" .-> EMU
  ASM -. "Seam 2: MechanicalAssemblyIR" .-> ENC
```

### 4.2 Gezielte Anpassungen an der bestehenden Codebasis

| Bestehender Baustein | Maßnahme | Konkreter Grund |
| :--- | :--- | :--- |
| **`src/workspaces/shell.ts` & `registry.ts`** | **Umbau auf echtes Lazy `import()`** | Derzeit wird `shield-view.ts` in `shell.ts` statisch importiert. Umstellung auf `registerWorkspaceLoader('shield', () => import('./views/shield/index'))` + eigenes `settingsStore`-Flag `shieldWorkspace: true`. |
| **`scripts/check-boundaries.mjs`** | **1 neue Sub-Boundary-Regel** | Verbietet statische Imports von `src/core/shield/**` außerhalb von `src/core/shield/**` und `src/workspaces/views/shield/**` — garantiert das 0-KB-Overhead-Gebot dauerhaft in der CI. |
| **`src/types/board.ts` & `board.json`** | **Gezielte Erweiterung** | Ergänzt `pcbThicknessMm`, `rows`/`rowPitchMm`, `boardConnectorKind`, `matingStackHeightMm`, `componentHeightMm`, `supportsShield`, `defaultShieldTopology`, `shieldPresets[]`, `baseBoardBody3d`, `enclosureFeatures`. Verifizierte Keep-Outs für `kcomp-v2` (OLED, Joystick, USB-B, Poti, Buzzer, DIP S1, Taster) & Presets für `kcomp-v2` und `esp32-s3-devkit`. |
| **`src/types/netlist.ts` & `src/core/netlist.ts`** | **Gezielte Erweiterung** | Ergänzt `scope: 'board' | 'shield-internal'`, `shieldEndpoints`, `maxCurrentMa`, `nominalVoltageV`, `shieldSignals` und `shieldCurrentMa` (100 % kompatibel mit bestehenden Konsumenten). |
| **`src/core/hardware/rules/types.ts` & `src/store/derived.ts`** | **Thin Bridge (`shield-summary.ts`)** | `deriveWorkspace()` ruft die winzige Funktion `summarizeShieldDocument()` (< 150 LOC, 0 Heavy-Imports) auf und speist `shieldPinClaims` & `shieldCurrentMa` in `HardwareRuleContext` und `computeUsbCurrent()` ein. |
| **`src/types/project.ts` & `src/core/persistence.ts`** | **Erweiterung + URL-Wächter** | Optionales `ProjectNode.shield?: ShieldDocument`. Keine Persistierung abgeleiteter Pour-Polygone; `#cfg=`-Größenwächter (~6 KB Limit) mit klarer Nutzer-Auswahl. |
| **Shield-Undo/Redo (`shieldSessionStore`)** | **Neu (Command Pattern)** | Eigener, lazy-initialisierter Command-Stack für 60-fps-Canvas-Operationen statt Full-JSON-Snapshots im globalen `state.undoStack`. |

---

## 5. Kanonische Datenmodelle & TypeScript-Verträge

### 5.1 Integer-Mikrometer-Koordinaten (`IntUm`)
Alle PCB- und 3D-Koordinaten nutzen **Integer-Mikrometer (`1_000 = 1.000 mm`)**:
- Keine IEEE-754-Rundungsfehler bei Clearance-Prüfungen (`0.1999999 < 0.200`).
- 1:1 kompatibel mit `clipper2-ts` (Integer-Pfade) und Gerber `%FSLAX46Y46*%` (`mm × 10⁶ = IntUm × 1000`).
- Kompaktes, deterministisches JSON.

### 5.2 Footprint-Vertrag (`kcomp-footprint/1` unter `catalog/footprints/`)

```ts
// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

export type IntUm = number;
export type CopperLayerId = 'F.Cu' | 'B.Cu';
export type MountingSide = 'top' | 'bottom';
export type PadShape = 'circle' | 'rect' | 'roundrect' | 'oval';
export type PadKind = 'tht' | 'smd' | 'npth';

export interface FootprintPadDef {
  readonly id: string;
  readonly name?: string;
  readonly kind: PadKind;
  readonly shape: PadShape;
  readonly xUm: IntUm;
  readonly yUm: IntUm;
  readonly widthUm: IntUm;
  readonly heightUm: IntUm;
  readonly drillUm?: IntUm;
  readonly slotLengthUm?: IntUm;
  readonly cornerRatio?: number;
  readonly layers: ReadonlyArray<CopperLayerId>;
  readonly pin1?: boolean;
  /** Verbindliche elektrische Rolle für ERC, Pattern-Synthese & künftigen Emulator. */
  readonly electricalRole?:
    | 'passive' | 'anode' | 'cathode'
    | 'gate' | 'drain' | 'source'
    | 'base' | 'collector' | 'emitter'
    | 'vcc' | 'gnd' | 'in' | 'out' | 'io' | 'wiper' | 'nc' | 'mech';
}

export type ElectricalModelKind =
  | 'resistor' | 'capacitor' | 'inductor' | 'potentiometer'
  | 'led' | 'diode' | 'zener'
  | 'nmos' | 'pmos' | 'npn' | 'pnp'
  | 'switch-momentary' | 'switch-spdt' | 'buzzer'
  | 'connector' | 'ic-generic' | 'testpoint' | 'mechanical';

export interface FootprintElectricalDefaults {
  readonly modelKind: ElectricalModelKind;
  readonly polarized?: boolean;
  readonly defaults?: {
    readonly resistanceOhm?: number;
    readonly powerRatingW?: number;
    readonly capacitanceF?: number;
    readonly forwardVoltageV?: number;
    readonly maxCurrentMa?: number;
    readonly vgsThV?: number;
    readonly rdsOnOhm?: number;
    readonly maxVoltageV?: number;
    readonly color?: 'red' | 'green' | 'yellow' | 'blue' | 'white' | 'rgb';
  };
}

export type Body3dPrimitive =
  | {
      readonly shape: 'box';
      readonly xUm: IntUm; readonly yUm: IntUm; readonly zUm: IntUm;
      readonly widthUm: IntUm; readonly depthUm: IntUm; readonly heightUm: IntUm;
      readonly colorHex?: string;
    }
  | {
      readonly shape: 'cylinder';
      readonly xUm: IntUm; readonly yUm: IntUm; readonly zUm: IntUm;
      readonly diameterUm: IntUm; readonly heightUm: IntUm;
      readonly axis?: 'z' | 'x' | 'y';
      readonly colorHex?: string;
    };

export type EnclosureFeatureKind =
  | 'side-port'       // USB, DC-Buchse, Schraubklemme, Kabelabgang
  | 'top-window'      // OLED, LED-Lichtleiter / Sichtfenster
  | 'top-actuator'    // Taster, Schiebeschalter, Poti-Achse, Joystick
  | 'acoustic'        // Buzzer-Schallöffnung
  | 'sensor-exposure' // Ultraschall, Umwelt-/Lichtsensor-Öffnung
  | 'rf-keepout'      // 2.4-GHz-Antenne (dünne nichtmetallische Wand)
  | 'mount-boss';     // Befestigungsdom / Schraubloch-Ausrichtung

export interface EnclosureFeatureHint {
  readonly id: string;
  readonly kind: EnclosureFeatureKind;
  readonly accessFace: 'top' | 'bottom' | 'north' | 'south' | 'east' | 'west';
  readonly xUm: IntUm;
  readonly yUm: IntUm;
  readonly zUm: IntUm;
  readonly widthUm: IntUm;
  readonly heightUm: IntUm;
  readonly clearanceUm?: IntUm;
  readonly label?: string;
}

export interface FootprintDef {
  readonly schema: 'kcomp-footprint/1';
  readonly id: string;
  readonly name: string;
  readonly category: 'passive' | 'semiconductor' | 'ic' | 'electromech' | 'connector' | 'mechanical';
  readonly mountType: 'tht' | 'smd' | 'mechanical';
  readonly refPrefix: string;
  readonly minSkillLevel?: 'beginner' | 'intermediate' | 'professional';
  readonly pads: ReadonlyArray<FootprintPadDef>;
  readonly courtyardUm: { xUm: IntUm; yUm: IntUm; widthUm: IntUm; heightUm: IntUm };
  readonly silkscreen: ReadonlyArray<
    | { readonly kind: 'line'; x1Um: IntUm; y1Um: IntUm; x2Um: IntUm; y2Um: IntUm; widthUm?: IntUm }
    | { readonly kind: 'rect'; xUm: IntUm; yUm: IntUm; widthUm: IntUm; heightUm: IntUm; widthStrokeUm?: IntUm }
    | { readonly kind: 'circle'; cxUm: IntUm; cyUm: IntUm; rUm: IntUm; widthStrokeUm?: IntUm }
    | { readonly kind: 'arc'; cxUm: IntUm; cyUm: IntUm; rUm: IntUm; startDeg: number; endDeg: number }
  >;
  readonly electrical: FootprintElectricalDefaults;
  readonly body3d: ReadonlyArray<Body3dPrimitive>;
  readonly enclosureFeatures?: ReadonlyArray<EnclosureFeatureHint>;
}
```

### 5.3 Optionale Katalog-Modul-Brücke (`catalog/modules/<id>/module.json`)
Bestehende 50 Module bleiben schlank und funktionieren per Auto-Fallback (generische `1×N`-Buchse / 4-Pin-I²C-Abgang) ab Tag 1. Optional ergänzt `module.json`:

```ts
export interface ModuleShieldBridgeSpec {
  readonly defaultMode: 'socket-on-shield' | 'cable-breakout' | 'replace-with-discrete';
  readonly socketFootprintId?: string;
  readonly padPinMap?: Readonly<Record<string, string>>;
  readonly discretePatternId?: string;
  readonly physicalMm?: {
    readonly widthMm: number;
    readonly heightMm: number;
    readonly thicknessMm: number;
    readonly maxHeightMm: number;
  };
  readonly enclosureFeatures?: ReadonlyArray<EnclosureFeatureHint>;
}
```

### 5.4 Kanonisches Shield-Dokument (`kcomp-shield/1`) & `ShieldLogicalSignal`

```ts
export const SHIELD_SCHEMA_ID = 'kcomp-shield/1' as const;
export type ShieldMountingTopology = 'top-shield' | 'carrier-baseboard' | 'wing-carrier';
export type FabProfileId = 'fab-standard-2layer' | 'lab-cnc-mill' | 'custom';

export interface PointUm {
  readonly xUm: IntUm;
  readonly yUm: IntUm;
}

export interface ShieldDesignRules {
  readonly profileId: FabProfileId;
  readonly minTraceWidthUm: IntUm;      // Fab: 200 | CNC: 600
  readonly defaultTraceWidthUm: IntUm;  // Fab: 300 | CNC: 800
  readonly powerTraceWidthUm: IntUm;    // Fab: 600 | CNC: 1200
  readonly minClearanceUm: IntUm;       // Fab: 200 | CNC: 450
  readonly minEdgeClearanceUm: IntUm;   // Fab: 300 | CNC: 500
  readonly minViaDrillUm: IntUm;        // Fab: 300 | CNC: 800
  readonly minViaDiameterUm: IntUm;     // Fab: 600 | CNC: 1800
  readonly minAnnularRingUm: IntUm;     // Fab: 150 | CNC: 450
  readonly minDrillToDrillUm: IntUm;    // Fab: 250 | CNC: 500
  readonly copperWeightOz: 1 | 2;
}

export interface ShieldBoardOutline {
  readonly presetId: string;
  readonly topology: ShieldMountingTopology;
  readonly thicknessUm: IntUm;
  readonly cornerRadiusUm: IntUm;
  readonly polygon: ReadonlyArray<PointUm>;
  readonly cutouts: ReadonlyArray<{
    readonly id: string;
    readonly reason?: string;
    readonly polygon: ReadonlyArray<PointUm>;
  }>;
}

export interface PlacedShieldPart {
  readonly id: string;
  readonly refDes: string;
  readonly footprintId: string;
  readonly valueLabel: string;
  readonly xUm: IntUm;
  readonly yUm: IntUm;
  readonly rotationDeg: number;
  readonly side: MountingSide;
  readonly locked?: boolean;
  readonly role?: 'base-header' | 'mounting-hole' | 'module-bridge' | 'discrete' | 'testpoint';
  readonly baseHeaderId?: string;
  readonly sourceModuleCompId?: string;
  readonly patternInstanceId?: string;
  readonly padNets: Readonly<Record<string, string>>;
  readonly electricalParams?: Readonly<Record<string, number | string | boolean>>;
}

export interface CircuitPatternInstance {
  readonly id: string;
  readonly patternId: string;
  readonly label: string;
  readonly boundBoardPins: Readonly<Record<string, string>>;
  readonly params: Readonly<Record<string, number | string | boolean>>;
  readonly partIds: ReadonlyArray<string>;
}

export interface ShieldNetDef {
  readonly id: string;
  readonly label: string;
  readonly kind: 'power' | 'gnd' | 'i2c' | 'uart' | 'reset' | 'signal';
  readonly scope: 'board' | 'shield-internal';
  readonly boardPinIds: ReadonlyArray<string>;
  readonly maxCurrentMa?: number;
  readonly nominalVoltageV?: number;
  readonly traceWidthOverrideUm?: IntUm;
}

export interface ShieldTraceSegment {
  readonly id: string;
  readonly netId: string;
  readonly layer: CopperLayerId;
  readonly x1Um: IntUm;
  readonly y1Um: IntUm;
  readonly x2Um: IntUm;
  readonly y2Um: IntUm;
  readonly widthUm: IntUm;
}

export interface ShieldVia {
  readonly id: string;
  readonly netId: string;
  readonly xUm: IntUm;
  readonly yUm: IntUm;
  readonly drillUm: IntUm;
  readonly diameterUm: IntUm;
}

export interface ShieldCopperZone {
  readonly id: string;
  readonly netId: string;
  readonly layer: CopperLayerId;
  readonly priority: number;
  readonly clearanceUm: IntUm;
  readonly thermalRelief: boolean;
  readonly thermalSpokeWidthUm: IntUm;
  readonly thermalGapUm: IntUm;
  readonly removeDeadCopper: boolean;
  readonly polygon: ReadonlyArray<PointUm>;
}

export interface ShieldGraphicItem {
  readonly id: string;
  readonly layer: 'F.SilkS' | 'B.SilkS';
  readonly kind: 'text' | 'qr-project' | 'line' | 'rect';
  readonly xUm: IntUm;
  readonly yUm: IntUm;
  readonly rotationDeg?: number;
  readonly text?: string;
  readonly heightUm?: IntUm;
  readonly strokeWidthUm?: IntUm;
  readonly sizeUm?: IntUm;
}

export interface ShieldDocument {
  readonly schema: typeof SHIELD_SCHEMA_ID;
  readonly boardId: string;
  readonly rules: ShieldDesignRules;
  readonly outline: ShieldBoardOutline;
  readonly nets: ReadonlyArray<ShieldNetDef>;
  readonly parts: ReadonlyArray<PlacedShieldPart>;
  readonly patterns: ReadonlyArray<CircuitPatternInstance>;
  readonly traces: ReadonlyArray<ShieldTraceSegment>;
  readonly vias: ReadonlyArray<ShieldVia>;
  readonly zones: ReadonlyArray<ShieldCopperZone>;
  readonly graphics: ReadonlyArray<ShieldGraphicItem>;
}

export type ShieldLogicalSignalKind =
  | 'digital-input' | 'digital-output' | 'pwm-output' | 'pwm-power-stage'
  | 'analog-input' | 'scaled-analog-input' | 'i2c-bus-tap' | 'uart-bus-tap' | 'power-input';

export interface ShieldLogicalSignal {
  readonly id: string;
  readonly label: string;
  readonly boardPinId: string;
  readonly kind: ShieldLogicalSignalKind;
  readonly activeLow?: boolean;
  readonly pullMode?: 'none' | 'internal-pullup' | 'external-pullup' | 'external-pulldown';
  readonly dividerRatio?: number;
  readonly unit?: string;
  readonly maxInputV?: number;
  readonly inductiveLoad?: boolean;
  readonly estimatedCurrentMa: number;
  readonly sourcePatternId?: string;
  readonly partIds: ReadonlyArray<string>;
}
```

---

## 6. Bauteil- & Mechanik-Portfolio (v1 Core vs. v1.5)

- **v1 Core (`v0.5.0`):**
  - *Passiv:* Widerstände axial liegend (RM 7.62 / 10.16 mm) & stehend (RM 2.54 mm), SMD `0805`/`1206`; Keramik-C (RM 2.54 / 5.08 mm, SMD `0805`); Elko radial (Ø 5 / 8 mm); Trimmer-Poti 3-Pin.
  - *Halbleiter & ICs:* LED 3 mm / 5 mm / SMD `0805` / 5-mm-RGB; Dioden `DO-35` (1N4148) & `DO-41` (1N4007 / 1N5819); BJT `TO-92`; Logic-Level-MOSFET `TO-220` & `SOT-23`; `DIP-4/8/14/16`-Sockel.
  - *Elektromechanik & Verbinder:* Kurzhubtaster `6×6 mm`, Schiebeschalter SPDT, Piezo-Buzzer Ø 12 mm, Schraubklemmen RM 5.08 / 3.5 mm (2/3-Pin), 1×N & 2×N Stift-/Buchsenleisten (RM 2.54 mm), 4-Pin-I²C-Buchse (2.54 mm / Qwiic / Grove), JST-XH (2/3/4-Pin), **Test Point** (1.0 mm / 2.0 mm).
  - *Mechanik:* Board-Presets (`Compact`, `Full+Cutouts`, `Wing/Carrier`), freie Polygon-Kontur + Cutouts, Eckenradien, Mounting Holes M2/M2.5/M3 (NPTH/PTH inkl. automatischer Schraubenkopf-/Standoff-Keep-Outs), Keep-Out- & Z-Höhenzonen, Silkscreen-Text & Polaritätsmarker.
- **v1.5 / v2 Erweiterung:** Frontplatten-Drehpoti & EC11-Encoder, `SOIC-8/16`, `SOT-223`, Relais 5 V, DC-Hohlstecker, Sicherungshalter, DIP-Schalter, Lötjumper, Langlöcher (Excellon `G85`), Maßlinien-Layer.

---

## 7. Technische Umsetzung: Rendering, Engines & Build-vs.-Buy

### 7.1 Rendering & Interaktion (60 fps auf 1024-px-Laptops)
- **Canvas 2D (HiDPI) mit 3-Ebenen-Caching:** (1) Static Base (Basisboard-X-Ray, Board-Kontur, Raster), (2) Copper & Parts (Pours, `B.Cu`/`F.Cu`, Pads, Vias, Silkscreen, Courtyards), (3) Interactive Overlay (MST-Ratsnest, 45°-Route, Live-Clearance-Halo, IPC-2221-Heatmap, DC-Multimeter, DRC-Marker).
- **Spatial Index:** Uniform Grid (`2540 µm` Zellen, ~90 LOC TS) für `O(1)` Hit-Testing & DRC-Broad-Phase.
- **Routing-UX:** 45°-Snap-Routing mit Knie-Wechsel (`/` / `Space`), Via + Layer-Flip (`V`), Pad-Center-Snap, Live-Clearance-Halo, optionaler Einzelnetz-A*-Vorschlag (`0.635 mm` / `0.3175 mm` Raster mit 45°-Glättung) — bewusst als *Assist*, nicht als Black-Box-Vollautorouter.

### 7.2 Build-vs.-Buy-Übersicht

| Subsystem | Strategie | Umsetzung |
| :--- | :--- | :--- |
| **2D Canvas, 2.5D X-Ray & Spatial Grid** | **Build** | Natives Canvas 2D + Uniform Grid (0 KB Dependency). |
| **Copper Pour, Thermal Reliefs & CNC-Offset** | **Buy (`1A`, lazy)** | **`clipper2-ts`** (~25 KB gzip, BSL-1.0) auf `IntUm`-Integer-Pfaden, strikt im lazy Shield-Chunk. |
| **ERC, DRC, IPC-2221, DC-Solver, Auto-Schematic** | **Build** | Modulare, 100 % DOM-freie Engines unter `src/core/shield/` (< 400 LOC je Datei). |
| **Gerber RS-274X, Excellon, BOM/CPL, iBOM, 1:1-Papier, CNC-SVG, KiCad `.kicad_pcb`, ZIP** | **Build** | Reines TS (Gerber `%FSLAX46Y46*%` mit `G36`/`G37` + `%LPD*%`/`%LPC*%`; ZIP mit `CRC32` + `CompressionStream('deflate-raw')`). |
| **Browser-Emulator (`v0.7.0+`)** | **Buy (Extension)** | `avr8js` (MIT) für AVR / MicroPython-WASM für ESP32-S3 hinter `DeviceTransport` in `src/extensions/`. |
| **3D-Gehäuse (`v0.7.0+`)** | **Build + Buy (Extension)** | OpenSCAD `.scad` & Laser-DXF (0 KB Eigenbau) + optional lazy `manifold-3d` WASM für STL/3MF in `src/extensions/`. |

---

## 8. Langfristige Extension Seams (`v0.7.0+`)

### 8.1 Seam 1: Browser-Board-, Modul- & Bauteil-Emulator
- **Unified Electrical Graph:** `ElectricalNetlist` vereint Board-Pin-Netze (inkl. K-Comp-DIP-Schalter), Katalog-Module und `shield-internal` Sub-Netze + `PlacedShieldPart.electricalParams` + typisierte `FootprintPadDef.electricalRole`.
- **Transport- & Artifact-Kompatibilität:** `EmulatorTransport implements DeviceTransport` (`src/services/device-transport.ts`) dockt direkt an `DeviceSessionController` an (Serial Monitor, Live-Plotter, FFT und `@KTEST` laufen 1:1). `IHexFirmwareArtifact` / `EspSegmentsFirmwareArtifact` (inkl. optionalem `elf`/`symbols`) und `MicroPythonScriptArtifact` passen bereits ohne Bruch.
- **Zweistufigkeit:** Stufe 1 (`v0.5.0-e`) = schneller DC-/Logik-Solver (< 250 LOC) für das Virtuelle Multimeter; Stufe 2 (`v0.7.0+`) = Event-/MNA-Co-Simulator gekoppelt an `avr8js` (ATmega328P / ATtiny85 in ~100 % Echtzeit im Web Worker) bzw. MicroPython-WASM für ESP32-S3.

### 8.2 Seam 2: Parametrische 3D-Gehäuse-Integration (`MechanicalAssemblyIR`)
- **Einheitliches 3D-Koordinatensystem (`IntUm`):** `Z = 0` ist die Oberseite des Basisboards; `top-shield` sitzt auf `z = header.matingStackHeightMm * 1000`; bei `carrier-baseboard` bildet der Carrier `Z = 0` und das Basisboard sitzt darüber.
- **Kanonisches DOM-freies IR (`kcomp-assembly/1`):**

```ts
export const ASSEMBLY_IR_SCHEMA_ID = 'kcomp-assembly/1' as const;

export interface AssemblyBoardLayer {
  readonly id: 'base-board' | 'shield-pcb';
  readonly zBottomUm: IntUm;
  readonly thicknessUm: IntUm;
  readonly cornerRadiusUm: IntUm;
  readonly outlinePolygon: ReadonlyArray<PointUm>;
  readonly cutouts: ReadonlyArray<ReadonlyArray<PointUm>>;
  readonly mountingHoles: ReadonlyArray<{
    readonly id: string;
    readonly xUm: IntUm;
    readonly yUm: IntUm;
    readonly drillUm: IntUm;
    readonly keepOutDiamUm: IntUm;
  }>;
}

export interface AssemblySolidBody {
  readonly id: string;
  readonly owner: 'base-board' | 'shield-part' | 'shield-module';
  readonly refDes?: string;
  readonly label: string;
  readonly primitives: ReadonlyArray<Body3dPrimitive>;
  readonly aabbUm: {
    readonly minX: IntUm; readonly minY: IntUm; readonly minZ: IntUm;
    readonly maxX: IntUm; readonly maxY: IntUm; readonly maxZ: IntUm;
  };
}

export interface MechanicalAssemblyIR {
  readonly schema: typeof ASSEMBLY_IR_SCHEMA_ID;
  readonly boardId: string;
  readonly topology: ShieldMountingTopology;
  readonly layers: ReadonlyArray<AssemblyBoardLayer>;
  readonly bodies: ReadonlyArray<AssemblySolidBody>;
  readonly enclosureFeatures: ReadonlyArray<EnclosureFeatureHint & {
    readonly ownerId: string;
    readonly worldXUm: IntUm;
    readonly worldYUm: IntUm;
    readonly worldZUm: IntUm;
  }>;
  readonly overallBoundsUm: {
    readonly minX: IntUm; readonly minY: IntUm; readonly minZ: IntUm;
    readonly maxX: IntUm; readonly maxY: IntUm; readonly maxZ: IntUm;
  };
  readonly collisions: ReadonlyArray<{
    readonly severity: 'error' | 'warning';
    readonly bodyAId: string;
    readonly bodyBId: string;
    readonly overlapVolumeUm3: number;
    readonly messageKey: string;
  }>;
}
```

---

## 9. Anti-Goals, Risikokontrolle & Phasenplan (`v0.5.0-a` → `v0.5.0-e`)

### 9.1 Bewusste Anti-Goals für `v0.5.0`
- Kein 4+-Layer- / Impedance-Controlled / Differential-Pair Routing.
- Kein Black-Box-Vollautorouter (nur 45°-Assist + optionaler Einzelnetz-A*-Vorschlag).
- Kein voller SPICE-Transientensimulator in `v0.5.0`.
- Keine Cloud-Abhängigkeit, kein Custom-Footprint-CAD-Editor, kein schweres 3D-CSG-Bundle im `v0.5.0`-Core.

### 9.2 Verbindliche Qualitäts-Gates
1. **Physische Maß-Verifikation (`7A`):** Header- und Loch-Koordinaten von `kcomp-v2` & `esp32-s3-devkit` gegen reale CAD-Quellen prüfen + 1:1-Papier-Steckprobe + reale Probe-Fertigung (JLCPCB & Labor-CNC) vor `v0.5.0`-Freigabe.
2. **Automatisierte CI-Gates pro Phase:** `npm run check` (`check:arch` inkl. Lazy-Isolation-Guard, `test:all`, `build`), `npm run i18n:check`, Golden-Gerber- & geometrische Property-Tests.
3. **Nicht-destruktive Pin-Synchronisation:** Ändert sich ein Pin im Hardware-Tab, bleiben Shield-Bauteile/Tracks erhalten und zeigen einen gezielten 1-Klick-Anpassungshinweis.

### 9.3 Inkrementeller Umsetzungsplan

| Phase | Liefergegenstand | Zentrale Module | Abnahmekriterium |
| :--- | :--- | :--- | :--- |
| **Pre-`a` (`7A`)** | **Board-Mechanik-Audit** | `src/boards/{kcomp-v2,esp32-s3-devkit}/board.json` | Verifizierte Header-, Loch-, Keep-Out-, Z-Höhen- & Preset-Daten. |
| **`v0.5.0-a`** | **Fundament, Lazy-Loader, Footprints & 2D/2.5D Canvas** | `src/types/{shield,board,netlist,project}.ts`, `catalog/footprints/`, `src/core/shield-summary.ts`, `src/core/shield/{model,commands,spatial-grid,assembly-ir}.ts`, `src/workspaces/shell.ts` (lazy `import()`), `src/workspaces/views/shield/`, `scripts/check-boundaries.mjs` | 0 KB Overhead im Hardware Workbench; Board-Presets mit gelockten Headern, Bauteilplatzierung, Undo/Redo, 2.5D-X-Ray-Kollisionscheck, `.kcomp.json`-Persistenz. |
| **`v0.5.0-b`** | **Circuit Patterns, Breadboard-Brücke & Logical Signals** | `src/core/shield/patterns/*`, `breadboard-bridge.ts`, `signal-synthesis.ts`, Erweiterung `netlist.ts` / `rules/` / `codegen/` / `selftest.ts` | 6 Circuit Patterns (inkl. E24 & Explode), Breadboard-Übernahme, automatische Codegen-/Regel-/`@KTEST`-Anbindung. |
| **`v0.5.0-c`** | **2-Layer-Routing, Copper Pours (`clipper2-ts`), ERC/DRC & Coach** | `src/core/shield/routing/*`, `drc/*`, `copper-pour.ts`, `preflight-coach.ts` | 45°-Routing, Via-Flip (`V`), MST-Ratsnest, Einzelnetz-A*-Assist, GND-Pour mit Thermals, IPC-2221-Overlay + 1-Klick-Fix, Fab- & CNC-Profile. |
| **`v0.5.0-d`** | **Fertigungs-Exporter & Labor-Dokumentation** | `src/core/shield/export/{gerber,excellon,bom-cpl,ibom,cnc-svg,paper-template,zip}.ts`, `shield-export-golden.test.ts` | 1-Klick-Fertigungs-ZIP, kalibrierte 1:1-Papier-Steckprobe, interaktive iBOM, Isolations-SVG, Golden-Tests & reale Probe-Fertigung bestanden. |
| **`v0.5.0-e`** | **Virtuelles Multimeter, Auto-Schaltplan, Silkscreen-QR & KiCad** | `dc-solver.ts`, `auto-schematic.ts`, `export/{qr-silkscreen,kicad-pcb}.ts`, EN/DE/SQ & 1024-px QA | Interaktives DC-Multimeter, Single-Graph Auto-Schaltplan, Vektor-QR-Code, `.kicad_pcb`-Export, alle CI-Gates & `docs/ROADMAP.md` aktuell. |
