# Hardware Workspace UI: Analysis & Concept

> **Status:** Draft 2026-12-22, **parked** as `#121` (resume notes and mockup: §13) · analysis and concept only, no code changes · snapshot `k-comp-configurator@90a7209` · decisions `H-D1`–`H-D10` open (§7) · UI/didactics review addendum (§12)
> **Scope:** The Hardware workspace on desktop (≥ 1024 px). This covers the right panel (today *Wiring → Modules / Board Pins* and *Code*), the stage chrome that reports state (warnings bar, HUD pills, onboard strip), and how both link to the canvas. The catalog on the left stays as it is (maintainer feedback: "reasonably okay"). Compact and medium layouts follow [`MOBILE_UI_CONCEPT.md`](./MOBILE_UI_CONCEPT.md).
> **Related:** [`MOBILE_UI_CONCEPT.md`](./MOBILE_UI_CONCEPT.md) (#91, #92, #95) · [`PLACEMENT_CONCEPT.md`](./PLACEMENT_CONCEPT.md) · [`BACKLOG.md`](./BACKLOG.md) #54 (C2 state slices), #07

**Key finding:** The right panel lists facts but does not answer the questions students actually ask.
- *Modules* shows every card fully expanded, yet the wiring on it is incomplete: power, GND and I²C lines are missing. To wire a module, students still need the canvas or the printed lab sheet.
- *Board Pins* repeats the board picture as a text list without its geometry. The few relevant facts are buried among "FREE" rows.
- *Board Pins* also hard-codes the K-Comp V2 pin IDs. It shows wrong headings on the ESP32-S3 and lists 18 pins that do not exist on the TinyArcBuddy as free.

**Proposal in one sentence:** A selection-driven panel with four tabs, each answering one question. The depth of each tab follows the skill level.
- **Modules:** a compact list grouped by bus; selecting a module opens a detail view with its complete wiring.
- **Board:** the board as resources (pins by capability, buses, timers, power, memory, DIP S1), linked to highlights on the board picture.
- **Checks:** every finding with its "why" and a fix, plus a pre-flight step before USB power.
- **Code:** unchanged.

## Contents

1. Method and scope
2. Users, tasks and didactic goals
3. Inventory (today)
4. Findings
5. Design principles
6. Concept
7. Decisions
8. Implementation plan
9. Proposed backlog rows
10. Verification
11. Open questions
12. Design & didactics review (addendum)
13. Status & resume notes

---

## 1. Method and Scope

- **Code read:**
  - `src/ui/inspector/`: `wiring-panel.ts`, `active-modules-panel.ts`, `catalog-panel.ts`, `onboard-strip.ts`, `warnings-footer.ts`.
  - `src/core/hardware/`: `pin-allocator.ts` and `rules/`.
  - `src/ui/modals/labsheet.ts`, `src/ui/workbench/wires/net-highlight.ts` and `src/store/settings-types.ts`.
  - The three `board.json` profiles.
- **Screenshots:**
  - Desktop at 1440 × 900 and 1440 × 1900, German UI, dark theme, Professional and Beginner.
  - Presets: `driver_license` and `env_station` (K-Comp V2), `esp32_iot_starter` (ESP32-S3), `tinyarc_arcade` (TinyArcBuddy), plus an empty project.
  - Driven by the CDP client in `scripts/browser/`, which `npm run audit:mobile` uses too. The screenshots are not committed.
- **Out of scope:**
  - the catalog;
  - the content of the Code tab;
  - the schematic & meter mode;
  - the Shield, Device and Program workspaces.

## 2. Users, Tasks and Didactic Goals

The Hardware workspace serves two groups:
- students, from their first lab (Beginner) up to their own projects (Professional);
- teachers, who check a setup before USB power goes on.

| # | Task (the student's question) | Answered today by | Problem |
| :--- | :--- | :--- | :--- |
| T1 | "What can I build in?" | catalog (left) | — (keep) |
| T2 | "Where exactly does each wire go?" | <ul><li>canvas wires</li><li>pin chips on the card (signal pins only)</li><li>printed lab sheet</li></ul> | Power, GND and I²C lines are missing in the UI; DIP positions appear only as small tags. |
| T3 | "Does everything fit together?" | <ul><li>warnings bar above the canvas</li><li>HUD pills</li><li>static notes on the cards</li></ul> | Technical texts at every level. Static notes look like live alarms. |
| T4 | "What can my board still do?" | *Board Pins* list | A pin list instead of capabilities. Wrong on two of the three boards. |
| T5 | "I want to change something": a pin, the supply, the address, an optional pin or an onboard part. | <ul><li>dragging dots on the canvas</li><li>unlabelled card toggles</li><li>four separate onboard toggles</li></ul> | No keyboard or touch path for rewiring. The meaning of the toggles is unclear. |
| T6 | "Why?" (a reserved pin, a timer, an address, 3.3 V) | tooltips, info modals | Explanations are hover-only or far away from the problem. |
| T7 | Teacher: "Is it safe to power on?" | lab sheet (print) | No pre-flight step inside the app. |

**Didactic goals (AGENTS §1):**
- Make hardware physics transparent: SRAM, current budget, logic levels, I²C and UART buses, AVR Timer1/Timer2, and strapping pins and ADC2/Wi-Fi on the ESP32-S3.
- Opt-in scaffolding.
- A sliding scale of abstraction across the skill levels.

**Learning-design principles used below** (multimedia learning and cognitive load):
- **Spatial contiguity / split attention:** information about a part of a picture belongs next to that part. A pin list far from the board makes students map "D8" to a header position in their heads.
- **Signaling:** highlight what matters (for example the free PWM pins) instead of listing everything.
- **Coherence and redundancy:** every extra copy of the same fact costs attention and adds no knowledge. Today the onboard state is shown in four places.
- **Segmenting and progressive disclosure:** show one module at a time in detail. Depth grows with the skill level.

## 3. Inventory (Today)

```text
┌ Catalog ─┬ Stage ───────────────────────────────────────┬ Right panel ─────────────┐
│ Modules  │ [warnings bar: one row per finding]          │ [Wiring 7] [Code (.ino)] │
│ /Circuit │ [legend] [Workbench|Schematic] [5V][SRAM]    │ [Modules 7][Board Pins   │
│ search   │                                              │            10 free]      │
│ topic /  │    board + module cards + wires              │  cards, fully expanded   │
│ bus      │                                              │  or the pin list         │
│ chips    │                              [zoom ⚙ ?]      │                          │
│ cards    │ ONBOARD [OLED][Joystick A2][LED S1-2] …      │                          │
└──────────┴──────────────────────────────────────────────┴──────────────────────────┘
```

Where each fact is shown today:

| Fact | Catalog | Stage | Panel: Modules | Panel: Board Pins | Lab sheet |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Onboard part on/off | category *Onboard* (+ / ✓) | strip pill; click on the board picture | ✕ in the onboard section | "Free" button | DIP section |
| Module pin → board pin | — | wires; pin flags on net hover | signal pins only | one row per pin | complete table incl. power and breadboard holes |
| I²C address | badge | card title | badge and unlabelled toggle | bus summary only | — |
| Live findings | — | warnings bar | — | — | safety notes |
| Free capacity | — | legend colours | — | list and counts | — |
| Budgets (5 V, SRAM) | — | HUD pills | mA per card | power rows | KPIs |

## 4. Findings

### 4.1 Modules sub-tab

| ID | Finding | Evidence |
| :--- | :--- | :--- |
| HF-01 | Every card is fully expanded: identity, badges, settings, pin chips, notes and actions. Four external modules and three onboard parts already fill the whole panel at 900 px, and the eye has no entry point. | `renderExternalCardHtml()` in `active-modules-panel.ts` |
| HF-02 | **The wiring is incomplete.** Power, GND and I²C lines are never listed; an I²C module shows only its address and header ("0x76", "H1"). The panel alone is not enough to wire a module. | `collectExternalSignalPins()` skips power roles and non-selectable pins. The full table exists only in the lab sheet (`labsheet.ts:405-450`). |
| HF-03 | Settings have no labels: "3.3V 5V", "0x76 0x77" and "+ DO". It is not clear whether a chip shows the current state or an option. | screenshots |
| HF-04 | Static module notes (`shortWarn`) look like live alarms (orange or red box). Their danger level is guessed by a regex over the translated text. | `active-modules-panel.ts:163` |
| HF-05 | Live findings are not shown on the affected module; they only appear in the global bar. | `warnings-footer.ts` |
| HF-06 | Titles are truncated ("Luftdruck- & Temperatursen…"). The only hint on how to rewire sits in an upper-case monospace section header. | screenshots |
| HF-07 | The external/onboard grouping hides the key concept: the onboard OLED shares the I²C bus and its address space with the BMP280 and the AHT10. | `env_station` |
| HF-08 | Rewiring works only by dragging dots on the canvas. There is no keyboard or touch path, no list of valid pins, and no reason why a pin is unsuitable. | `getSuitableBoardPins()` exists (DOM-free) but the panel does not offer it. |

### 4.2 Board Pins sub-tab

| ID | Finding | Evidence |
| :--- | :--- | :--- |
| HF-09 | A spatial fact without the space: the list "D13 … D0" repeats the board picture but drops where each pin is. Students wire by position. | screenshots |
| HF-10 | **Noise:** in `env_station`, 11 of 27 rows are green "FREE" badges. The status column mixes four visual languages: the free badge, a module name, 🔒 with a reason, and a "Free" button. | `k2-pro-env-tall-pins` |
| HF-11 | **Pin-centric instead of capability-centric.** Students ask "is there still a PWM, analog or interrupt pin?". The answer is a grey 9 px hint on each row. | screenshots |
| HF-12 | **Resources stay invisible:** timers (Timer1 → D9/D10), interrupts (INT0/INT1), ADC channels, UART kind and the I²C address space. The data exists (`board.json` `caps`, `mcuResources.timerPwmPins`, rules), but it only surfaces as a warning after a conflict. | `avr-timers.ts`, `board.json` |
| HF-13 | **Bug:** the K-Comp pin IDs are hard-coded (D13…D0, A0–A5, H1–H3, `PWR_*`).<ul><li>**TinyArcBuddy** (PB0–PB5): 18 non-existent pins are listed as "FREE". The heading says "18 free I/O" and the tab says "0 free".</li><li>**ESP32-S3:** the heading reads "ESP32-S3 DevKit — K-COMP BOARD PINS OVERVIEW" (`inspector.boardPinsHead`), and the group "Digital & PWM (D0–D13)" (`inspector.groupDigital`) sits above GPIO pins.</li></ul>This violates AGENTS §2.2 (declarative registries instead of board switches). | `wiring-panel.ts:182-321` (K-Comp branch), `wiring-panel.ts:116-180` (pin-mux branch) |
| HF-14 | Rails and buses are drawn as pseudo-pins, for example "5V — shared — 4 modules" and "RESET S1-1 ON". | `wiring-panel.ts:289-301` |
| HF-15 | A state-changing action ("Free", which switches an onboard part off) is hidden inside an overview list. | `data-free-ob` |

### 4.3 Stage chrome

| ID | Finding | Evidence |
| :--- | :--- | :--- |
| HF-16 | The warnings bar shows one row per finding above the canvas, also for advisories. Beginners read driver internals ("… (updateButtonStart() needs ≤ 20 ms)"). With two hints the canvas loses about 75 px. | `k2-beg-driver-modules` |
| HF-17 | Three status systems share the top edge (legend, warnings, HUD pills), each with its own visual language. | screenshots |
| HF-18 | Pin labels are hover-only, so "where is D8?" means hunting with the mouse, and touch has no hover at all. | `renderPinFlags()` in `net-highlight.ts` ("strictly hover-only") |
| HF-19 | DIP S1 positions are a physical step before power-on, but they appear only as tags ("S1-4") and in the print sheet. `renderDipStrip()` targets `#dipStrip`, which `index.html` no longer contains, so it is a dead render path. | `onboard-strip.ts:140`, `main.ts:74` |

### 4.4 Cross-cutting

| ID | Finding |
| :--- | :--- |
| HF-20 | Onboard parts can be toggled in four places, with four different affordances: the catalog category (+ / ✓), the strip pill, ✕ in the panel and "Free" in Board Pins, plus the board picture itself. |
| HF-21 | There is no shared selection model. A card click focuses and pans; details live in modals; panel and canvas highlight each other only on hover. |
| HF-22 | The lab sheet treats pins that stay unconnected on purpose (BMP280 `SDO` as address config, MQ-135 `DO` as optional output) as errors. The wiring list shows "⚠ NICHT ZUGEWIESEN (zuerst Pin freigeben!)", and the BOM counts them as jumper wires: 16 instead of 14 for `env_station`, because `labsheet.ts` counts every entry of `def.pins`. |

## 5. Design Principles

1. **Space answers "where", the panel answers "what, how much, why".** Pin positions are shown on the board picture; the panel shows capacity, users and reasons (spatial contiguity).
2. **One selection, one detail view** (master–detail). Nothing is permanently expanded.
3. **The board is a set of resources, not a list of pins.**
4. **Complete wiring per module:** every line including power and GND, with the header or breadboard hole and the wire colour. The panel must be enough to wire the hardware without the print sheet.
5. **Explain at the point of need.** Every reserved pin, every setting and every finding has a one-line "why".
6. **One control per action.** Every other place mirrors the state.
7. **Depth follows the skill level; the structure does not.** All levels see the same layout.
8. **Board-agnostic by data.** No board or pin IDs in UI code.
9. **Touch parity.** No information is hover-only.

## 6. Concept

### 6.1 Information architecture

```text
┌ Catalog ─┬ Stage ────────────────────────────────┬ Panel ──────────────────────────────┐
│ as today │ [legend] [mode]   [5 V][SRAM][ℹ 2]    │ Modules 7│Board 10│Checks ℹ2│Code   │
│          │                                       │                                     │
│          │  board, module cards, wires           │ Modules: list ⇄ detail              │
│          │  · selection: its pins are labelled   │ Board:   resources → pins glow on   │
│          │  · Board-tab hover: pins glow         │          the board picture          │
│          │                          [zoom ⚙ ?]   │ Checks:  findings + pre-flight      │
│          │ ONBOARD [OLED][START S1-4] …          │ Code:    unchanged                  │
└──────────┴───────────────────────────────────────┴─────────────────────────────────────┘
```

| Tab | Question it answers | Badge |
| :--- | :--- | :--- |
| **Modules** | "What did I build in, and how do I connect it?" | number of parts |
| **Board** | "What can my board still do, and where?" | number of free signal pins |
| **Checks** | "Does everything fit? What must I fix before plugging in USB?" | worst severity and count |
| **Code** | "What does the program look like?" | — |

**Selection model:**
- There is one selection: a module instance, an onboard part, a discrete part or a board pin. A click or tap on the canvas or in a list selects; Escape or a click on empty canvas clears it.
- The **Modules** tab shows the detail of the selection. The **Code** tab highlights its code (as today). The **Board** tab marks the selection's resource rows.
- Selecting never switches tabs on its own. A double-click, or the long-press sheet on touch (#95), opens the detail from any tab.
- Hover remains an enhancement for fine pointers: a list row and its canvas card highlight each other, and a resource chip lights up its pins on the board.

### 6.2 Modules: list and detail

**List** (default view, `env_station`):

```text
┌ MODULES (7) ───────────────────────────────────┐
│ I²C BUS · SDA A4 · SCL A5 · 3 devices          │
│  ▣ Air pressure & temperature             ✓    │
│    BMP280 · 0x76 · header H1                   │
│  ▣ Humidity & temperature                 ℹ 2  │
│    AHT10 · 0x38 · header H2                    │
│  ◫ OLED display · onboard                 ✓    │
│    0x3C                                        │
│ ANALOG                                         │
│  ▣ Air quality (gas)                      ✓    │
│    MQ-135 · A3 · ~150 mA                       │
│ DIGITAL / 1-WIRE                               │
│  ▣ Waterproof temperature probe           ✓    │
│    DS18B20 · D8                                │
│ ONBOARD · SWITCHED BY S1                       │
│  ◫ START button · S1-4                    ✓    │
│  ◫ SELECT button · S1-5                   ✓    │
└────────────────────────────────────────────────┘
```

- **Rows have two lines** instead of truncating. Line 1 holds the role name and the status (✓, ℹ n tips, ▲ n warnings, ● n errors). Line 2 holds the model and one connection summary.
- **Grouped by connection kind:**
  - I²C bus (onboard devices included, because sharing one bus is the lesson);
  - UART (hardware or software);
  - analog;
  - PWM;
  - digital / 1-wire;
  - onboard parts without a bus;
  - discrete circuit (Pro).

  Each group header names the shared resource, for example the bus pins and the number of addresses.
- **Interaction:** a click opens the detail; hover highlights the card on the canvas; a "⋯" menu holds Info and Remove.

**Detail** (drill-in with a back button):

```text
┌ ← Modules                              ⓘ  ⋯   ──┐
│ [img] Air pressure & temperature                │
│       BMP280 · I²C · ~3 mA                      │
│                                                 │
│ CONNECTION               header H1 (top left)   │
│  Module  →  Board             Wire              │
│  VCC     →  H1 VCC (5 V)      ■ red             │
│  GND     →  H1 GND            ■ black           │
│  SCL     →  H1 SCL = A5       ■ yellow          │
│  SDA     →  H1 SDA = A4       ■ green           │
│  [Use another header ▾]                         │
│                                                 │
│ SETTINGS                                        │
│  Supply        ● 5 V    ○ 3.3 V          why?   │
│  I²C address   ● 0x76   ○ 0x77           why?   │
│                                                 │
│ CHECKS         ✓ nothing to fix                 │
│ GOOD TO KNOW   module note, if any (with level) │
│ USES           5 V ~3 mA · SRAM · address 0x76  │
│                                      [Remove]   │
└─────────────────────────────────────────────────┘
```

- **Connection:** the complete table from the same projection as the lab sheet (§6.9). It includes power, GND and bus lines, the physical location (header, breadboard hole, carrier row) and the wire colour from the pin spec. Hovering a row highlights that wire on the canvas. Optional and config pins that stay unconnected appear as "leave free" with their reason (BMP280 `SDO` → address 0x76), never as an error (HF-22).
- **Settings** carry labels and a one-line "why", for example "0x76 when SDO is tied to GND, 0x77 when tied to VCC; two sensors of the same type need different addresses". The text comes from the existing `i2cAddrOptions[].note`. The existing feature flags still gate the controls (`i2cAddressSwitch`, `powerRailSwitch`, `optionalPins`).
- **Checks and Good to know are separate:**
  - *Checks* lists only the live findings about this module (filtered by `subjects`, §6.9).
  - *Good to know* holds the static module note with an explicit level (§6.9). That replaces the regex.
- **Pin and header picker** (replaces drag as the primary path on keyboard and touch; drag stays):

```text
 DQ → D8                                [change ▾]
 ┌ Pins for DQ (digital in/out) ────────────────┐
 │ FREE        D2  D5  D6  D7  D9 … D13         │
 │ ONBOARD     D3 START · D4 SELECT             │
 │             (turns S1-4 / S1-5 off)          │
 │ RESERVED    D0, D1 — USB serial       why?   │
 └──────────────────────────────────────────────┘
```

  The candidates come from `getSuitableBoardPins()`. Hovering one previews the wire on the canvas; a click calls `reassignComponentPin()`, which is one undo step. The picker teaches capabilities: unsuitable pins are listed with their reason instead of being silently missing.
- **Discrete parts (Pro):** the existing editor (`src/ui/circuit/inspector-panel.ts`) becomes their detail view, so everything placed on the board is found under Modules.

### 6.3 Board: resources instead of a pin list

```text
┌ K-Comp V2 · ATmega328P · 5 V logic ───────────────┐
│ DIGITAL PINS                      9 of 12 free    │
│  D2 D5 D6 D7 D9 D10 D11 D12 D13                   │
│ ANALOG INPUTS (ADC)               1 of 2 free     │
│  A0 · in use: A3 MQ-135 · fixed: A1 A2 joystick   │
│ PWM (analogWrite)                 5 of 6 free     │
│  ~D5 ~D6 ~D9 ~D10 ~D11 · in use: ~D3 START        │
│ INTERRUPTS                        1 of 2 free     │
│  INT0 = D2 · in use: INT1 = D3 START              │
│ I²C BUS (SDA A4 / SCL A5)         3 devices       │
│  0x3C OLED · 0x38 AHT10 · 0x76 BMP280             │
│  headers  H1 ● BMP280   H2 ● AHT10   H3 ◐ 5 V used│
│ SERIAL (UART)                                     │
│  hardware UART: USB upload & monitor (D0, D1)     │
│ 5 V CURRENT      ~227 / 500 mA   ███████░░░░      │
│ MEMORY (SRAM)    67 %            ███████░░░  OLED │
│ DIP SWITCH S1    set before USB power             │
│   ON ▮ ▯ ▯ ▮ ▮ ▯ ▯ ▯                              │
│      1 2 3 4 5 6 7 8                              │
└───────────────────────────────────────────────────┘
```

- **Every row is a resource with capacity, users and free items.**
  - Chips are interactive. Hovering lights the pins on the board picture (free in green, used in grey, reserved in red). A click selects the pin, and a pin popover on the canvas shows its label, capabilities, user and the reason it is reserved.
  - This popover answers "what is D8?" at the place where D8 is.
- **The rows come from data, never from board IDs:**
  - `pins[*].caps`, `signalPin`, `blocked*`, `dip`, `onboard`, `adcChannel` and `strapping`;
  - `capabilities.*`, `mcuResources.timerPwmPins`, `i2cHeaders`, `dipSwitches` and `electrical`;
  - `DerivedWorkspace`: `dipStates`, `uartAssignments`, `sram` and `usbCurrent`.
- **Partial use is real:** in `env_station`, `PWR_5V` already feeds the MQ-135, so the allocator powers the DS18B20 from `H3_VCC` (lab sheet: "I2C H3 VCC (5V)"). H3 is therefore neither free nor taken: its I²C lines are free, its 5 V pin is used. Header chips must show this state.
- **Per board:**
  - **ESP32-S3:** GPIO with ADC1 (Wi-Fi safe) vs ADC2 (blocked while Wi-Fi is on), strapping pins (usable with care), I²C via the GPIO matrix (default 8/9), three UARTs and 3.3 V logic.
  - **TinyArcBuddy:** PB0–PB5 and their onboard users; external modules are not supported.
- **Depth by level** (§6.7): Beginner sees digital, analog, I²C, current, memory and DIP S1 in plain words. Pro also sees timers per PWM pair (Timer0 ~D5 ~D6 · Timer1 ~D9 ~D10 · Timer2 ~D3 ~D11), ADC resolution and reference, and pin numbers or code expressions (`pinNum`, `mcuExpr`).
- **The DIP S1 card is an instruction, not a status:** it says how to set the physical switch before power-on. It replaces the dead `renderDipStrip()` path.
- **A complete pin table:** see `H-D4`. Option (b) offers it as a generated "All pins" disclosure for Pro. Otherwise the lab sheet stays the place for a full printed list.

### 6.4 Checks

```text
┌ CHECKS ────────────────────────────────────────────┐
│ ✓ no errors · ✓ no warnings · ℹ 2 tips             │
│ ℹ The humidity sensor needs up to 80 ms per        │
│   reading; START reacts later meanwhile.           │
│   [show AHT10] [show START]        (Pro: + detail) │
│ ℹ … the same for SELECT                            │
│ ───────────────────────────────────────────────    │
│ BEFORE YOU PLUG IN USB                             │
│  ☐ DIP S1: 1 ON · 4 ON · 5 ON, all others off      │
│  ☐ no module has 5 V and GND swapped               │
│  ☐ every wire matches the connection lists         │
│  [Open lab sheet]                                  │
└────────────────────────────────────────────────────┘
```

- **Severity** follows today's flags:
  - `critical` or `actionNeeded` → **error**;
  - any other non-advisory finding → **warning**;
  - `advisory` → **tip**.
- **Texts adapt to the level:**
  - Beginner: plain text; tips collapse into "2 tips for later".
  - Intermediate: plain text, tips visible.
  - Pro: plain text plus the technical detail (driver, function, timing numbers).
- **Quick fixes and locate** move here from the warnings bar, unchanged.
- **The stage keeps a status chip** next to the HUD pills (`✓` / `ℹ 2` / `▲ 1` / `● 1`); a click opens Checks. In addition:
  - an error marks the affected card on the canvas and its list row;
  - a new error raises one toast.
- **The pre-flight list** links the app to the lab sheet's STOPP step. Its checkboxes are local to the session and are not saved in the project.

### 6.5 Canvas links

- **Selected module:** its pin flags stay visible (today they appear only on net hover), so the student sees where the module's wires end.
- **Capability highlight:** hovering a Board-tab row or chip lights the matching pins. On touch, a tap switches to the board section and flashes the pins, as the catalog's locate button does today.
- **Pin popover:** a click on a board pin shows its label, capabilities, user and the reason it is reserved, with a link to the module.
- **"Label all pins":** a toggle in the HUD options draws persistent labels for every signal pin, using the collision-avoiding layout of the pin flags. It is off by default (`H-D9`).
- **SVG and print export** strip all of these overlays, as they already strip `#pinFlagsLayer`.

### 6.6 Onboard parts and DIP S1

- **One canonical toggle:** the onboard strip under the canvas plus a click on the part in the board picture. Both are physical places that already show the DIP tags.
- **The lists mirror the state:**
  - Active onboard parts appear in the Modules list in their group (the OLED in the I²C bus group).
  - Their detail view shows the pins, the DIP switch and a "Switch off (S1-4 off)" button, which runs the same mutation as the strip.
- **The catalog category *Onboard* stays as a discovery view.** It uses the same on/off wording instead of + / ✓ (`H-D7`).
- **The "Free" button disappears** together with the pin list. The pin picker offers "D3 · START (turns S1-4 off)" as an explicit, explained choice instead.

### 6.7 Skill levels

| Area | Beginner | Intermediate | Professional |
| :--- | :--- | :--- | :--- |
| Modules list | grouped, with status | + address and header in line 2 | same |
| Detail: connection | complete table with wire colours and locations | + pin / header picker | + pin numbers and code expressions |
| Detail: settings | read-only (defaults) | address and optional pins (flags as today) | + supply rail (flag as today) |
| Board | digital, analog, I²C, current, memory and DIP S1 in plain words | + PWM, interrupts, UART, I²C addresses | + timers per PWM pair, ADC channels and resolution, strapping (ESP32), detailed reasons |
| Checks | errors and warnings in plain words; tips collapsed | + tips (plain) | + technical detail |
| Canvas | selected module labelled; capability highlight | same | + "label all pins" toggle |

The existing feature flags still gate the controls. Everything beyond the flags follows `basePreset` through a new `getHardwareSkillCapabilities()`, the same pattern as `getShieldSkillCapabilities()`. No new feature flags are needed (#64).

### 6.8 Mobile and touch

This section follows [`MOBILE_UI_CONCEPT.md`](./MOBILE_UI_CONCEPT.md).

- **Compact:**
  - The bottom-nav section `wiring` hosts Modules, Board and Checks as a segmented control; `code` stays its own section, so the #91 sections are unchanged.
  - List → detail is the native phone pattern.
  - A resource chip or "show on board" switches to the `board` section and flashes the pins.
- **Medium (#92):** the same component opens as a side sheet next to the canvas.
- **Touch (#95):**
  - A tap on a card selects it, and the detail opens as a sheet.
  - The pin picker is the primary way to rewire.
  - No information is hover-only: the labels for the selection stay visible.
- **Container queries** style the panel's internals (#92).

### 6.9 Architecture and data contracts

**DOM-free projections** (headless and unit-testable, in `src/core/hardware/`):

```ts
// module-wiring.ts — one source for the panel and the lab sheet
export interface ModuleWiringRow {
  compPinId: string;                 // 'SDA'
  role: string;                      // 'I2C_SDA'
  boardPinId: string | null;         // 'H1_SDA'
  boardLabel: string;                // 'H1 SDA'
  via: 'pin' | 'header' | 'breadboard' | 'carrier';
  location?: string;                 // 'header H1 (top left)', 'breadboard j12'
  wireColor: string;                 // hex from the pin spec
  netId: string | null;
  optional: boolean;
}
export function buildModuleWiring(inst: ActiveComponentInstance, ctx: WiringContext): ModuleWiringRow[];

// board-resources.ts — the Board tab, board-agnostic
export type BoardResourceKind =
  'digital' | 'analog' | 'pwm' | 'interrupt' | 'i2c' | 'uart' | 'power' | 'memory' | 'dip' | 'reserved' | 'strapping';
export interface BoardResourceItem {
  id: string;                                        // pin, header, address or switch
  state: 'free' | 'used' | 'onboard' | 'reserved';
  user?: string;                                     // instance or onboard id
  reason?: string;                                   // from blockedReason / note / rules
}
export interface BoardResourceGroup {
  kind: BoardResourceKind;
  total: number;
  free: number;
  items: BoardResourceItem[];
  detail?: Readonly<Record<string, readonly string[]>>; // e.g. { timer1: ['D9', 'D10'] }
}
export function computeBoardResources(board: BoardProfile, snap: HardwareSnapshot): BoardResourceGroup[];
```

- **Sources:**
  - `board.json` (see §6.3);
  - claims from `getExternalPinClaims()` and `getOnboardPinUsage()`;
  - `DerivedWorkspace`.

  The code contains no board or pin IDs. That fixes HF-13 for good, and a test per board guards it.
- **Findings metadata:**
  - `WarningItem` gains:
    - `ruleId` (the rule's `id`);
    - `severity` (`error`, `warning` or `tip`, derived as in §6.4);
    - `subjects` (`instanceIds`, `onboardIds`, `pinIds`);
    - an optional technical `detail`.
  - Each rule fills these fields; `text` stays the plain sentence.
  - Module notes get an explicit level next to `shortWarn`, in the EN-first guide frontmatter (14 modules use it today).
- **UI:**
  - New in `src/ui/inspector/`: `panel-tabs.ts`, `modules-list.ts`, `module-detail.ts`, `pin-picker.ts`, `board-panel.ts` and `checks-panel.ts`.
  - New `src/ui/workbench/pin-labels.ts` draws the persistent labels and the capability highlight. It shares the flag layout of `wires/net-highlight.ts`.
  - Retired: `buildAllBoardPinsHtml()` and the cards in `active-modules-panel.ts`.
- **State:**
  - `uiSessionStore` gains `inspectorTab` and `inspectorDetailId`.
  - `wiringSubTab`, `pinFilter` and `collapsedPinGroups` are retired.
  - The selection is `canvasSelection` (done in #54 C2): one module, one part or one wire.
- **Budgets:**
  - every new file stays under 450 lines (LOC ratchet);
  - no new dependency;
  - all strings go through `node scripts/i18n-tool.mjs set`, and obsolete keys are removed (`unused --strict`).

### 6.10 Anti-goals

- No redesign of the catalog.
- No change to the electrical model, the pin allocator or the rule logic; this concept only adds projections and metadata.
- Drag-to-rewire on the canvas stays.
- No less physics for Professionals: the Pro level shows more than today.
- No new dependencies and no UI framework.

## 7. Decisions

Open: to be decided by the maintainer.

| ID | Question | Options | Recommendation |
| :--- | :--- | :--- | :--- |
| `H-D1` | Panel structure and naming | (a) top-level tabs `Modules · Board · Checks · Code` (DE `Module · Board · Prüfen · Code`); (b) keep `Wiring · Code` with a segmented control `Modules · Board · Checks` inside; (c) `Project · Code` with sections | **(a)**: no nested tabs, and each tab has its own badge. On compact it maps to (b) automatically (§6.8). |
| `H-D2` | Grouping of the Modules list | (a) by connection kind, onboard included; (b) external / onboard (today); (c) placement order | **(a)**: the shared I²C bus becomes visible. |
| `H-D3` | Where the module detail appears | (a) drill-in inside the panel (list ⇄ detail); (b) accordion inside the list; (c) popover next to the card on the canvas | **(a)**: the same component works on compact and medium, and nothing stays expanded. |
| `H-D4` | What replaces Board Pins | (a) the Board resource tab + canvas highlights and popovers; (b) (a) plus a generated "All pins" table for Pro; (c) keep the list and only fix HF-13 | **(a)**. The lab sheet keeps the full printed list; (b) if teachers need an on-screen table. |
| `H-D5` | Warnings bar | (a) Checks tab + stage chip, bar removed (errors also on the card plus one toast); (b) bar collapsed to one line; (c) both | **(a)** |
| `H-D6` | Tips for Beginners | (a) collapsed into a count, plain text, no technical detail; (b) always fully visible | **(a)** |
| `H-D7` | Onboard toggles | (a) onboard strip and board picture are canonical, lists mirror, catalog category stays with the same wording; (b) catalog only; (c) as today | **(a)** |
| `H-D8` | Rewiring in the panel | (a) pin and header picker in the detail, drag stays; (b) drag only | **(a)** |
| `H-D9` | Pin labels on the canvas | (a) the selection is always labelled, "label all pins" off by default; (b) all labels on for Beginners; (c) hover only (today) | **(a)**: the board silkscreen already carries the names, and the selection is what matters. |
| `H-D10` | HF-13 before the redesign | (a) a small fix now (board-neutral headings, groups from `board.pins`) with a regression test; (b) only through `HU-6` | **(a)**: the TinyArcBuddy view is wrong in class today, and the fix is small. |

## 8. Implementation Plan

**Principles:**
- Bugfixes (B), refactorings (R) and features (F) never mix (AGENTS §3).
- Every step is usable on its own and passes `npm run check`.
- UI steps compare CDP screenshots (desktop `hardware`, compact `wiring`) against the previous step.

| Step | Type | Content | Tests | Needs |
| :--- | :--- | :--- | :--- | :--- |
| `HU-0` | B | Fix HF-13 in Board Pins (if `H-D10` = a): board-neutral headings, groups from `board.pins`, no phantom pins. | Vitest: each of the three boards renders only its own pins; no "K-Comp" heading on the other boards. | — |
| `HU-1` | R | `buildModuleWiring()`; the lab sheet uses it with unchanged output. | Golden test of the lab sheet's wiring table. | — |
| `HU-2` | R | `computeBoardResources()` | One test per board (K-Comp V2, ESP32-S3, TinyArcBuddy). | — |
| `HU-3` | R | Findings metadata (`ruleId`, `severity`, `subjects`, `detail`) and module-note levels; UI unchanged. | One test per rule. | — |
| `HU-4` | F | Modules list (grouped, two-line rows, status) and detail drill-in (connection table, labelled settings, notes split, uses), inside today's Modules sub-tab. | jsdom: grouping, detail, selection sync, feature flags. | HU-1, HU-3 |
| `HU-5` | F | Pin and header picker in the detail. | Candidates equal `getSuitableBoardPins()`; one undo step. | HU-4 |
| `HU-6` | F | Board tab replaces Board Pins; capability highlight and pin popover; four-tab panel. | Per board and level; tab badges. | HU-2 |
| `HU-7` | F | Checks tab, stage status chip (bar removed), level-adapted texts, pre-flight list. | Severities, counts, Beginner collapse. | HU-3, HU-6 |
| `HU-8` | F | Persistent labels for the selection and the "label all pins" toggle. | Flag layout; SVG export strips the labels. | HU-4 |
| `HU-9` | F | Onboard consolidation (`H-D7`) and the DIP S1 instruction card. | One toggle path; the card matches `dipStates`. | HU-6 |
| `HU-10` | R | Cleanup: old panel code, i18n keys, dead `renderDipStrip()`, docs (ARCHITECTURE Task → Files row; this concept moves to `docs/archive/`). | `i18n-tool unused --strict`, doc-drift. | all |

## 9. Proposed Backlog Rows

IDs are assigned when the rows move into `BACKLOG.md` after the decisions.

| Step | Prio | Area | Title |
| :--- | :--- | :--- | :--- |
| `HU-0` | `P1` | UI / Boards | Board Pins: board-neutral headings and no phantom pins (ESP32-S3, TinyArcBuddy) |
| `HU-1` | `P2` | Core / Lab sheet | Shared module-wiring projection |
| `HU-2` | `P2` | Core / Boards | Board resource projection |
| `HU-3` | `P2` | Core / Rules | Findings metadata and module-note levels |
| `HU-4` | `P1` | UI / Hardware | Modules list and detail |
| `HU-5` | `P1` | UI / Hardware / Touch | Pin and header picker |
| `HU-6` | `P1` | UI / Hardware / Pedagogy | Board resource tab |
| `HU-7` | `P1` | UI / Hardware / Pedagogy | Checks tab and stage status chip |
| `HU-8` | `P2` | UI / Workbench | Persistent pin labels |
| `HU-9` | `P2` | UI / Onboard | Onboard consolidation and DIP S1 card |
| `HU-10` | `P2` | Modularity / Docs | Cleanup after the Hardware UI rework |

## 10. Verification

- **Vitest and jsdom (deterministic, in CI):**
  - the projections (resources for all three boards; wiring parity with the lab sheet; findings metadata);
  - panel rendering per board and per level;
  - selection sync between canvas and panel;
  - tab badges;
  - i18n parity.
- **`npm run audit:mobile`:** compare the compact `wiring` view and the desktop `hardware` view against a baseline after each UI step.
- **Classroom check** with three to five students, once before and once after, using the same three tasks. Measure the time and the errors.
  1. "Where do the four wires of the BMP280 go?"
  2. "You want to dim an LED. Which pins are possible?"
  3. "Fix the conflict" (a prepared preset).

## 11. Open Questions

- **Q1:** Do students wire from the screen (laptop next to the board) or from the printed lab sheet? The answer decides how much the connection table must carry (wire colours, breadboard holes).
- **Q2:** Do Beginners set the DIP switch S1 themselves, or is it preset by the teacher? This decides how prominent the DIP card is at the Beginner level.
- **Q3:** Do teachers use Board Pins today for something the Board tab would lose, such as a quick look at all free pins during class? This feeds `H-D4` (b).
- **Q4:** Should the pre-flight list in Checks become a deliberate stop that must be acknowledged before the Device workspace flashes, or stay a reminder?

---

## 12. Design & Didactics Review (Addendum)

> Added 2026-12-22 · external UI/UX and classroom-didactics review of §§1–11 against the live codebase (`index.html`, `01-base-layout.css`, `wiring-panel.ts`, `active-modules-panel.ts`, `warnings-footer.ts`, `labsheet.ts`, `circuit/inspector-panel.ts`, `MOBILE_UI_CONCEPT.md`). Intended as input before locking `H-D1`–`H-D10`.

### 12.1 Information architecture & 340 px layout budget (`H-D1`)

- **340 px × 130 % × EN/DE/SQ stress test:** `--inspector-w` defaults to `340px` (`src/styles/01-base-layout.css`), while `--ui-font-scale` scales up to `1.30`. Four top-level tabs with text + badges (`Modules 7 | Board 9 | Checks ℹ2 | Code`, plus longer DE/SQ labels) risk wrapping, truncation, or sub-legible type.
- **Category asymmetry & desktop/mobile drift:** `Modules`, `Board`, and `Checks` are three lenses on hardware wiring, whereas `Code` is a distinct output artifact with its own toolbar, API drawer, structure blocks, and flash shortcut (`index.html`). Compact layout (§6.8) already falls back to two-tier `Wiring (Modules | Board | Checks)` vs. `Code`.
- **Proposed refinements:**
  - Re-evaluate **`H-D1 (b)`** (`Hardware` | `Code` top-level + a compact 28–30 px segmented control `Modules · Board · Checks`) for 100 % desktop/mobile mental-model parity and zero width pressure at 130 % scale.
  - If keeping **`H-D1 (a)`**: suppress badges on `Checks` when clean (show counter/dot only on warnings/errors), keep `Board` badge numeric-only, visually separate `Code` (subtle divider or monospace accent), and add an automated acceptance check at `340 px` × `1.30` scale across EN/DE/SQ.

### 12.2 Safety & error escalation (`H-D5`)

- **Risk of removing the warnings bar completely:** Toasts auto-dismiss (high change-blindness risk when students look down at the breadboard), and a small stage chip (`● 1`) next to `5V` and `SRAM` is easy to miss for critical faults (3.3 V module on 5 V, I²C address collision, missing required pin, USB over-current). Routing every conflict through `Checks` also turns today's 1-click Quick-Fix into a 3-step round-trip.
- **Root cause of HF-16** was advisory noise (`updateButtonStart() needs ≤ 20 ms`), not critical alerts.
- **Proposed refinement (`H-D5` variant `a+`):**
  - **Tips (`ℹ`) and non-critical warnings (`▲`):** move exclusively to `Checks` + stage chip (0 px canvas loss in normal use).
  - **Critical / action-needed findings (`●`):** display a single-line compact floating alert pill at the top of the canvas with a direct **1-click Quick-Fix** and a `+N more → Checks` link. It disappears automatically once resolved.

### 12.3 Selection model & master–detail ergonomics (`§6.1`, `H-D3`)

- **Hidden double-click & desktop/touch mismatch:** Under "selecting never switches tabs on its own", clicking a module on the canvas while on `Board` or `Checks` yields no visible panel response on desktop, whereas touch (§6.8) opens the detail on a single tap.
- **Back-and-forth tax when wiring sequentially:** Stepping through 7 modules via `← Modules` → scroll → click is repetitive, and the relationship between `← Modules` and clearing the selection is unspecified.
- **Proposed refinements:**
  - **1:1 sync inside `Modules`:** single-click on a canvas card opens its detail directly; clicking empty canvas closes the detail and clears selection.
  - **Discoverable bridge from other tabs:** clicking a card while on `Board`, `Checks`, or `Code` keeps the current tab active (preventing surprise switches) but shows an explicit context strip (`BMP280 selected · [Open wiring & details →]`) or an inline floating action bar on the selected canvas card.
  - **Detail stepper (`‹ 2 / 7 ›`):** add previous/next controls next to `← Modules` in the detail header so students can wire an entire project sequentially like a guided walkthrough.
  - **Explicit `Escape` priority chain & focus return:** `1. close picker/popover → 2. cancel placement → 3. close detail & clear selection`, returning keyboard focus to the originating list row.
  - **Drop per-row `⋯` menus in the list:** with only two secondary actions (`Info`, `Remove`), a per-row menu adds touch clutter and an extra click; keep list rows clean and place `ⓘ` and `Remove` inside the detail view (plus `Del` / long-press on canvas).

### 12.4 Desk-side wiring didactics (`§6.2`, `§6.4`, `Q1`–`Q4`)

- **Missing infrastructure wires (breadboard feeders & I²C expansion rails):** `labsheet.ts` lists board-to-breadboard power feeders, rail bridges, and ESP32 carrier feeders that do not belong to any single module. Without them in the UI, screen-only wiring (`Q1`) leaves breadboard columns unpowered.
  - *Fix:* when `breadboardRails` or `carrierFeeders` are active, show a compact **"Base wiring (breadboard rails)"** card at the top of `Modules` (step 0).
- **Physical pin order & inline voltage callout:** Order connection rows to match the physical pin header order on the breakout PCB (left-to-right), not alphabetically, and highlight `3.3 V ONLY` directly on the `VCC` row instead of burying it under *Good to know*.
- **Ephemeral per-wire check-off (session-only):** Allow optional local checkboxes on connection rows (automatically reset when a pin is rewired) with a subtle list progress indicator (`3/4 wired`) so students do not lose their place between screen and breadboard.
- **Dynamic pre-flight checklist & `Q4`:** Replace generic static items (prone to checkbox fatigue) with circuit-derived checks: DIP S1 positions (only on DIP boards), 3.3 V verification (only when 3.3 V modules are present), non-default I²C address jumper reminder (only when changed), and breadboard feeder reminder (only when active). For `Q4`, avoid a hard flash blocker in Device (slows rapid code iteration); show a high-visibility **"Ready for USB"** state readable from across the lab bench and a non-blocking banner in Device only when hardware changed since the last check.

### 12.5 Didactic progression & physics transparency (`§6.3`, `§6.6`, `§6.7`)

- **Two gaps in the skill matrix (§6.7):**
  1. **Pin picker gated to Intermediate:** keeping canvas drag for Beginners while hiding the picker breaks touch/keyboard parity and blocks Beginner conflict-fixing tasks (§10 task 3). *Fix:* enable a simplified pin picker for Beginners (`FREE` and `ONBOARD` first; reserved reasons collapsed under *"Why are other pins unavailable?"*).
  2. **Hidden Board resources for Beginners:** if a Beginner places a PWM actuator or UART module, that resource should appear **just-in-time** in `Board` (in plain language) rather than remaining invisible.
- **Board resource interactivity & transparency:**
  - **Category spotlight:** hovering or clicking a resource heading (e.g. `PWM (analogWrite)`) highlights *all* pins of that capability on the board at once (with a tap-to-pin toggle on touch) — directly answering *"which pins can dim an LED?"*.
  - **Expandable budget breakdowns:** clicking `5V CURRENT` or `MEMORY (SRAM)` expands the existing `usbCurrent.lines` / `sram.lines` top consumers (`MQ-135: 150 mA`, `OLED buffer: 1030 B`).
  - **Inline timer coupling in the pin picker:** show shared timer pairs at decision time (e.g. `~D9 (Timer1) · ~D10 (Timer1 — shared with Servo)`).
- **Hardware ↔ Code bridge:** add a `Show in Code →` link in the module detail (and show the generated instance/pin identifier at Intermediate/Pro) to connect physical pins directly to generated code.
- **DIP S1 card clarity:** indicate physical switch orientation (`ON ↑ / OFF ↓` matching the PCB silkscreen), show per-switch role on hover/tap (especially `S1-1: Auto-Reset`) with board highlight, and decide explicitly whether the graphic is read-only instruction or an interactive toggle.
- **Inline disclosures instead of tiny `why?` links:** replace small `why?` text links with ≥ 24 px `ⓘ` inline disclosure controls that expand a 1–2 line explanation in place.

### 12.6 Codebase blind spots & accessibility

- **`#btnOledMode` in the top-right HUD (`index.html`, `warnings-footer.ts`):** Not accounted for in §6.1. Adding `[ℹ 2]` beside `[5V] [SRAM] [OLED: Full]` crowds the top HUD on 1024–1280 px viewports. *Fix:* move OLED Full/Paged into the onboard OLED's detail `Settings` (with 1024 B vs. 160 B explanation) and offer it as a 1-click Quick-Fix inside `MEMORY (SRAM)` / `Checks` when SRAM ≥ 70 %.
- **Discrete circuits detail (`Pro`, `src/ui/circuit/inspector-panel.ts`):** The existing editor (5-band resistor colors, E24 presets, internal circuit nets, `Start Wire`, `Open Shield`) needs an explicit wrapper and grouping plan (including Circuit Patterns) in `HU-4`–`HU-10` to avoid visual/behavioral drift.
- **Edge states missing from mockups:**
  - *Empty board:* guided 3-step onboarding prompt in `Modules` (plus preset hint for Beginners).
  - *Duplicate instances* (e.g. 2× `BMP280`): disambiguate line 1 (`#1`/`#2` or code name) so identical titles remain scannable.
  - *Unassigned required pin:* explicit red action cue in line 2 (`● Pin missing (DQ) — tap to assign`).
- **Reframing Principle 6 & `H-D7`:** Because onboard parts are legitimately reachable from the strip, board graphic, catalog, detail view, and pin picker, the real fix for HF-20 is **consistent on/off vocabulary and affordance** across all entry points (never a destructive red `✕` and never `+ / ✓` in the catalog, always clear `On / Off` with DIP context).
- **Color-vision deficiency & Light Mode (`#03`):** Never rely on green/grey/red alone; pair color with shape/symbol (`○` free, `■` module, `S1-x` onboard, `🔒`/`×` reserved, `⚡`/`⏚`/`⇄` wire roles) across Board chips, canvas highlights, and connection tables, and verify WCAG-AA contrast in Light Mode.
- **Pin popover & "Label all pins" collision guards:** Clamp canvas pin popovers to the viewport (avoiding HUD overlaps) and render them as compact bottom sheets at `< 600 px`; render "Label all pins" (`H-D9`) as compact short badges rather than full callout flags so 1024 px viewports stay legible.

### 12.7 Suggested adjustments to decisions (`H-D1`–`H-D10`), plan & verification

| Decision | Review recommendation |
| :--- | :--- |
| `H-D1` | Prefer **(b)** for 340 px / 130 % / SQ / mobile parity, or enforce a strict width & badge budget on **(a)**. |
| `H-D2` | Confirm **(a)**; add optional top "Base wiring" group when breadboard/carrier rails are active. |
| `H-D3` | Confirm **(a)**; add `‹ / ›` detail stepper and non-tab-switching selection bridge from other tabs. |
| `H-D4` | Prefer **(b)** over (a): a collapsed data-driven `<details>` "All pins" table at the bottom of `Board` (Intermediate/Pro) covers `Q3` at 1 line of cost. |
| `H-D5` | Replace pure (a) with **(a+)**: tips/warnings in `Checks` + chip; critical/action-needed faults keep a 1-line floating alert pill with 1-click Quick-Fix. |
| `H-D6` | Confirm **(a)**. |
| `H-D7` | Confirm **(a)** with consistent On/Off semantics (no red `✕`) and an explicit read-only vs. toggle choice for the DIP S1 graphic. |
| `H-D8` | Confirm **(a)**, enabled for **all** skill levels (simplified for Beginners). |
| `H-D9` | Confirm **(a)** with compact badge styling when "Label all pins" is toggled on. |
| `H-D10` | Confirm **(a)** — ship `HU-0` immediately. |

- **Coordination with `MOBILE_UI_CONCEPT.md` and `#54` C2:** `HU-0`–`HU-3` are DOM-free and safe to execute immediately. From `HU-4` onward, build all new inspector components with container queries (`#92`) and `--tap-min`/`--tap-comfort` tokens (`#87`) from day one to avoid rework; explicitly schedule `#btnOledMode` migration, discrete-part detail integration, and Light Mode QA (`#03`) inside `HU-4`–`HU-9`.
- **Verification additions (§10):** Extend the classroom check with two transfer/physics tasks:
  4. *"Add a second BMP280 — what happens and how do you fix it?"*
  5. *"Why does this setup draw this much current / SRAM?"*

---

## 13. Status & Resume Notes

> Parked 2026-12-22 as `#121` in [`BACKLOG.md`](./BACKLOG.md): no time to decide or build this now. Nothing in this concept is implemented. Start here when resuming.

### 13.1 Where Everything Is

| What | Where |
| :--- | :--- |
| Analysis, decisions, plan and review | this file, §1–§12 |
| Mockup source and its checks | [`mockups/hardware-ui/`](./mockups/hardware-ui/README.md) |
| Interactive mockup | a private Design canvas in the maintainer's claude.ai account, with its version history; it can be re-created from the source |

### 13.2 What the Mockup Shows

The `env_station` preset on K-Comp V2: 7 modules, 14 wires, ~227 mA, SRAM 1379 / 2048 B (67 %).
- **Demo bar:** skill level, `H-D1` (a)/(b) and `H-D5` (a)/(a+).
- **Modules:** a list grouped by connection kind. The detail has:
  - the connection table in physical pin order;
  - a check-off per wire, with progress ("2/4 gesteckt");
  - the stepper ‹ n / N ›;
  - labelled settings with ⓘ disclosures;
  - "Show in Code →".
- **Pin picker for all levels:** simplified for Beginners; Pro also shows the timer notes.
- **Board:**
  - resource blocks that light up their pins on the board;
  - header chips that show partial use (H3 ◐);
  - the DIP S1 card (ON ↑ / OFF ↓, the role of each switch on hover);
  - current and SRAM breakdowns, with a quick fix for SRAM;
  - the "All pins" table for Intermediate and Pro;
  - the UART block just-in-time for Beginners.
- **Checks:** findings with fixes, a pre-flight list built from the circuit, and "Ready for USB".
- **Selection outside Modules:** clicking a card shows the strip "… ausgewählt · Details →". In (a+) an error also shows the alert pill with a one-click fix.
- **OLED Full/Paged:** the setting sits in the OLED detail instead of the HUD button. Paged takes SRAM from 67 % to 24 % (buffer 1030 B → 136 B).
- **Pin states:** colour plus shape. "Label all pins" uses compact badges.

### 13.3 Measured: `H-D1` at 340 px and 130 %

Setup: the mockup panel (340 px, DE labels), with CSS `zoom: 1.3` standing in for `--ui-font-scale: 1.30`.

| Variant | 100 % | 130 % | Fits 340 px |
| :--- | :--- | :--- | :--- |
| (a) four tabs with badges | 302 px | 392 px | no |
| (b) top tabs `Hardware · Code` | 119 px | 155 px | yes |
| (b) segmented control `Module · Board · Prüfen` | 255 px | 330 px + 28 px margin = 358 px | only without the count badge on Modules (about 328 px) |

The check from §12.1 in the real app (EN, DE and SQ) is still to do.

### 13.4 Current Recommendation (Not Decided)

- **`H-D1`: (b).** The measurement rules out (a) at 130 %. Drop the count badge on Modules; keep the numeric badge on Board and the findings badge on Checks.
- **`H-D5`: (a+).** Tips and warnings go to Checks and the status chip; only errors get the alert pill.
- **`H-D2`–`H-D4` and `H-D6`–`H-D10`:** as in §12.7.
- **`Q1`–`Q4` (§11):** open. `Q1` decides how much the connection table must carry.

### 13.5 Data Findings to Settle First

They came up while building the mockup and do not depend on the UI decisions.
1. **Joystick axes:** in `board.json` the pins say A1 = VRX and A2 = VRY, but `onboard_joystick` says "A2 (VRX) / A1 (VRY)". One of them is wrong.
2. **OLED buffer:** the i18n text says 1024 B (Full) and 160 B (Paged); `board.json` `modeVariants` say 1030 B and 136 B. The mockup uses `board.json`. *(Solved with `#218`: the texts have the numbers of `board.json`.)*
3. **HF-22:** the lab sheet treats `SDO` and `DO` as unassigned and counts them as jumper wires (16 instead of 14).
4. **§12.1** writes `Board 9`. The Board badge counts free signal pins: 10 for `env_station` (9 digital + A0), as in the §6 diagram.

### 13.6 Not Covered by the Mockup

Drag-to-rewire, the catalog, the content of the Code tab, switching headers, the Escape chain, compact and medium layouts, ESP32-S3 and TinyArcBuddy, Light Mode, and the EN and SQ texts.

### 13.7 How to Resume

1. Open the mockup (§13.1) and follow the German note next to the artboard.
2. Decide `H-D1` and `H-D5` with the toggles in the demo bar.
3. Decide `H-D2`–`H-D4` and `H-D6`–`H-D10` (§7, §12.7), and answer `Q1`–`Q4` (§11).
4. Settle the data findings (§13.5).
5. Record the decisions in §7, add the rows from §9 to `BACKLOG.md` next to `#121` and start with `HU-0`.
6. Delete this section once the work has started.
