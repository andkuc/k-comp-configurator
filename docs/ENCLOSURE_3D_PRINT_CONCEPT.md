# K-Comp Configurator — Enclosure & 3D-Print Workspace: Pedagogical & Architectural Concept

> **Status:** Draft for maintainer review (2026-12-21). Concept only, no code. Open decisions are in §11; nothing here is binding until agreed.
> **Scope:** A fifth, lazy-loaded workspace. It turns the project's mechanical truth (`kcomp-assembly/1`) into enclosures that can be 3D-printed, laser-cut or edited as code-CAD, 100 % in the browser.
> **Related:** [`AGENTS.md`](../AGENTS.md) · [`ARCHITECTURE.md`](./ARCHITECTURE.md) · [`archive/SHIELD_EDITOR_ARCHITECTURE.md`](./archive/SHIELD_EDITOR_ARCHITECTURE.md) (decision `8A`, Seam 2, §7.2) · [`CODE_BLOCKS_CONCEPT.md`](./CODE_BLOCKS_CONCEPT.md) · [`howto/model-shield-module-3d.md`](./howto/model-shield-module-3d.md)
>
> **Supersedes** the enclosure row of the archived Shield concept (§7.2: "Build + Buy (Extension) … in `src/extensions/`"). The enclosure becomes a first-class lazy workspace like Shield PCB. OpenSCAD and DXF stay in-house; `manifold-3d` stays strictly lazy behind a kernel port (§2.5, §4).

## 0. Decision Summary (proposed)

| # | Topic | Proposal |
| :--- | :--- | :--- |
| **E1** | Product shape | 5th top-level workspace `enclosure` (lazy). Works for a bare base board **and** with a Shield. The Shield workspace gets a read-only *enclosure lens*, not a sub-phase. |
| **E2** | Source of truth | Persist **intent only** (`kcomp-enclosure/1`, sparse, one per `ProjectNode`). All geometry is derived deterministically from `kcomp-assembly/1` plus declarative data and is never persisted (same rule as copper pours, `4A`). |
| **E3** | Manufacturing compensation | The design intent travels with the project. Printer compensation (clearance, hole compensation, bed, material) stays **local** in `settingsStore`, like compile-server profiles, and is calibrated with a generated coupon. |
| **E4** | Geometry kernel | **Dual-track (Option D):** one declarative CSG graph feeds two consumers. **Manifold-3D** WASM (Apache-2.0, lazy, in a Web Worker) handles preview, STL/3MF and geometric DFM. Pure-TS emitters produce OpenSCAD `.scad` and DXF/SVG. No OpenCascade in core. |
| **E5** | Geometry vocabulary | A closed set of 17 node kinds with 1:1 semantics in Manifold **and** OpenSCAD: explicit circle segment counts, rounding only via circles and hull. Both outputs agree by construction. |
| **E6** | Units & frames | Integer µm (`IntUm`) end to end. Floats in mm exist only inside the kernel adapter. There is exactly one explicit conversion from the board frame to the kernel frame. |
| **E7** | Print-DFM | A Pre-Flight Coach like the Shield's, in two tiers: semantic rules (pure, headless) and geometric rules (kernel *probes*, judged by pure functions). Issues carry i18n keys, physics values and 1-click fixes that are undoable document patches. |
| **E8** | Extensibility | Zero-core-edit: boards, modules, connectors, fasteners and materials are data; feature kinds are typed providers in an exhaustive registry. |
| **E9** | Boundaries | `src/core/enclosure/` (lazy, zero dependencies), `src/services/geometry/` (the only importer of `manifold-3d`), `src/workspaces/views/enclosure/` (UI, worker, three.js). 0 KB for Hardware, Program, Device and Shield. |
| **E10** | Clean eject | Removable in minutes (3 folders, 1 descriptor, 1 flag, 1 dependency). Projects with an `enclosure` section still load. |

---

## 1. Pedagogical Vision: Make Manufacturing Physics Visible

### 1.1 The third sliding scale

The configurator already teaches two ladders: firmware (Blocks → Flat-C → C++ → bare metal) and electronics (Hardware → Circuit Patterns → explode → KiCad). The enclosure adds a third ladder for mechanics and manufacturing, with the same opt-in scaffolding.

| Level | Mechanics (this concept) | Firmware analog | Electronics analog | What becomes visible |
| :--- | :--- | :--- | :--- | :--- |
| **L0 Protect** | 1-click bumper or tray around the real board | Structure Pattern in the Code tab | Breadboard | Outline, feet, protruding ports |
| **L1 Configure** | Template plus 3–6 physical knobs (wall measured in *lines*, lid, fit) | Configured Code Blocks | Circuit Pattern parameters | Walls = n × nozzle, fits, Z budget |
| **L2 Design** | Feature list with overrides, mount sites, lid joints, fasteners, panels | Editing the Flat-C scaffold | Exploded pattern parts | Plug envelopes, overhangs, strain, heat |
| **L3 Engineer** | Printer profiles, custom features, waivers, layer-by-layer analysis | C++ and own libraries | Free routing + DRC tuning | Slicer physics, tolerance stack-up |
| **L4 Own CAD** | One-way eject to OpenSCAD; graph JSON for other code-CAD tools | Bare metal | KiCad escape hatch | Everything: it is the learner's design now |

The learning cycle from `CODE_BLOCKS_CONCEPT.md` §1.1 carries over:
1. **See:** live section, X-ray, layer scrubber.
2. **Understand:** a physics card with the formula and today's numbers.
3. **Use:** print, assemble, measure.
4. **Master:** remove the scaffolding through overrides, own features, eject.

**Explainability rule:** every automatic decision records its provenance (`template | board | shield | module | user`) and the physics adjustments applied to it (`mating-envelope`, `teardrop`, `open-notch`, `thermal-gap`, `viewing-taper`). The UI answers "why does this cut-out look like this?" in one click.

### 1.2 Physics catalog

The values are classroom starting points. The coupon (§6.1) replaces them with measured values.

| Phenomenon | Physics | How learners see it | Rules |
| :--- | :--- | :--- | :--- |
| Extrusion width | Walls consist of whole lines: wall ≈ n × nozzle (0.4 → 0.8 / 1.2 / 1.6 / 2.0 mm). Slicer overlap is explained at Pro level. | The wall knob counts lines ("1.6 mm = 4 lines"); the section view shows them | `WALL-01/02/04` |
| Layer height | Heights snap to layer multiples. Floors and lids need ≥ 4 solid layers. The first layer squishes outward (elephant foot). | Z values snap to the layer grid; 0.4 mm bottom chamfer | `WALL-03`, `OVH-02` |
| Overhang & bridging | A layer may overhang the one below by at most h·tan θ (0.2 mm · tan 45° = 0.2 mm). Beyond that it must bridge, which works up to ≈ 10–20 mm. | Layer scrubber paints unsupported regions red; round holes in walls become teardrops | `OVH-01/05`, `HOLE-01` |
| Anisotropy | The bond between layers (Z) is the weak direction | Orientation gizmo per part; springs are printed flat; bosses get gussets | `FAST-02`, `OVH-04` |
| Fits & tolerance | Holes print undersized, pegs oversized; clearance is a property of *this* printer | Coupon → `clearanceUm`; fit classes press / snug / slide / loose | `FIT-01..03` |
| Fasteners | ISO 273 clearance holes (M2 2.4 · M2.5 2.9 · M3 3.4 mm, medium series); ISO 4032 nuts (M3: s 5.5, m 2.4 mm); pilot and insert holes measured with the coupon; boss OD ≥ 2.2 d | Stack view: screw · boss · insert · PCB | `FAST-01..05` |
| Connector mating | The plug's overmold, not the receptacle, sizes the cut-out, and the plug must reach full insertion through the wall | Receptacle plus a translucent plug ghost; port test in the coupon | `CONN-01..03` |
| Heat | Linear regulator: P = (V_in − V_out)·I. Junction: T_j ≈ T_air + P·θ_JA (TO-220 without heatsink ≈ 50–65 K/W, see datasheet). PLA softens at ≈ 55–60 °C, PETG at ≈ 75–80 °C. | Thermal card fed by the Hardware tab's current estimate; heat halo in X-ray | `THERM-01/02`, `SENS-01` |
| Sensors & optics | Field-of-view and viewing cones (w = w_active + 2·d·tan θ), ultrasonic echoes from aperture walls, self-heating of temperature/humidity sensors | Cones in X-ray; windows taper live | `SENS-02`, `ACC-03` |
| RF | Metal inserts and screws, and conductive filaments, detune 2.4 GHz antennas; radar windows follow the module's datasheet guidance | Keep-out volumes, material warnings | `RF-01/02` |
| Human access | Buttons need caps or openings. A joystick needs r ≥ r_shaft + h·tan θ_tilt + c. Fingers need room around plugs. | Access cones, grip envelopes | `ACC-01/02` |
| Assembly | Parts must be able to move into place: ports that protrude force open notches up to the parting plane, and a screwdriver needs a free axis | Exploded view with numbered steps; tool-axis cylinders | `ASM-01..03`, `FAST-04` |
| Cost & time | Mass ≈ V·ρ (thin walls are nearly solid); time ≈ V / volumetric flow | Mass and time badge as ranges, compared across variants | `PRINT-02` |

### 1.3 Worked example: the K-Comp V2 Z budget (real `board.json` data)

```text
K-Comp V2 · template "box" · PLA · nozzle 0.4 · layer 0.2 · clearance 0.2      (z = 0: top of the base PCB)
floor top       −6.6 mm  4 × M3×5 nylon feet (MH1/3/4/6) stand in hex pockets; M2 nuts end at −3.2 → 3.4 mm air
board           −1.6 … 0
split plane     ≥ 11.2   USB-B (top 10.6) and 9 V jack (top 11.0) protrude 4.6 / 4.1 mm beyond the west edge
                         → their wall cut-outs become open notches up to the split plane (vertical assembly)
lid underside   ≥ 20.0   LM7805 / LD1117V33 TO-220 tabs end at 19.5 (+ 0.5 air)
lid top         ≤ 22.5   joystick thumb cap starts at 23.0 (− 0.5)  → 1.6 mm lid: underside ∈ [20.0, 20.8]
⚠ ASM-01        the onboard WH148 pot can (Ø16.4 on its 12.6 mm axis) ends at 20.8 and needs ≥ 21.3 with 0.5 air,
                above the window; its M7 bushing and shaft leave through the south wall (ENC_POT, axis z = 12.6)
                fixes: local lid dome or window over the pot · lid step along the south wall · shorter pot (measure first)
⚠ THERM-02      only 0.5–1.3 mm air between the regulator tabs and a PLA lid.
                At 9 V / 180 mA: P = 4 V · 0.18 A = 0.72 W → T_j ≈ 27 °C + 0.72 W · 65 K/W ≈ 74 °C > PLA ≈ 55–60 °C
                fixes: local lid dome over the regulators · vent slots · materialIntent PETG · USB supply
joystick hole   r ≥ 2.4 + h·tan θ_tilt + c   (h = lid plane − gimbal pivot, taken from the hint's cone)
OLED window     ≈ 8 mm deep (display at ≈ 13 mm) → ±30° viewing cone needs +2·8·tan 30° ≈ +9.2 mm → tapered well
```

The real data contains a trade-off between ergonomics (height of the joystick cap) and heat (the standing TO-220 tabs). Students discover it, quantify it and choose a fix, instead of finding a warped lid after two hours of printing.

The average air inside the box warms by only ≈ 2–3 K (P / (h·A) with h ≈ 5–10 W/(m²·K) and A ≈ 0.05 m²). The problem is the *local hot spot*, which is a lesson in itself.

The other boards call for different strategies:
- **ESP32-S3 DevKitC-1** has no mounting holes, so the board is held by *cradle* clips along its long edges, or by bosses at the carrier's holes when a wing-carrier Shield exists. The antenna keep-out bans inserts and screws inside its volume.
- **TinyArcBuddy** (coin cell, 3 arcade buttons, OLED) gets a `box` with a screw lid. Data gaps show up as `DATA-01` infos:
  - there is no battery or service-access hint yet;
  - `MH2` (x = 49.9) and `MH4` (x = 50.9) disagree and should be checked on a real PCB. The coupon's hole-pattern frame catches such errors before a long print.

### 1.4 Skill matrix

The matrix mirrors `src/workspaces/views/shield/skill-capabilities.ts` (`getEnclosureSkillCapabilities(preset)`). Presets shape defaults and visibility but never alter data: a Professional design opened at Beginner level renders identically and shows its overrides read-only.

| Capability | Beginner | Intermediate | Professional |
| :--- | :--- | :--- | :--- |
| Templates | `bumper` · `tray` · `box` (friction lid) | + `box-panel`, all lid joints | + custom features, multi-part (M3) |
| Knobs | Sturdiness (3/4/5 lines), lid on/off, labels on/off | Wall, floor, gap, corners, edges, fit class, split plane | Everything, including pinned split and headroom |
| Feature list | Read-only, with provenance | Suppress · move · grow · shape · fit | + disable auto-adjust, graph inspector |
| Cabled modules | Defaults | Mount sites (inside / panel / outside) | + rotation, custom panel layout |
| Fastening | Keep feet / self-tap | + heat-set, captive nut, cradle | + per-boss overrides |
| Printer | Preset + coupon | + several profiles | + full profile, laser profile |
| Coach | Traffic light + 1-click fixes | + numbers and formulas | + geometric layers, waivers with a reason |
| Views | 3D, X-ray, section slider | + drawing with dimensions, exploded steps, layer scrubber | + unfolded net, plate editor |
| Exports | Oriented 3MF/STL, coupon, assembly sheet | + `.scad` (literal), DXF/SVG panel, bundle ZIP | + parametric `.scad`, graph JSON |

Three classroom vignettes:
- **Beginner, K-Comp V2:**
  1. The student opens the tab. A `tray` already fits, with ports, OLED, joystick and breadboard left free.
  2. The coach says "printer not calibrated → 10-minute coupon first". The student prints it, taps the key that slides, then prints the tray.
  3. The existing nylon feet drop into hex pockets and two edge detents hold the board, so no extra screws are needed.

  Learned: walls are made of lines, fits belong to the printer, and the plug is bigger than the socket.
- **Intermediate, ESP32-S3 + wing-carrier Shield + BMP280 + OLED:**
  1. The student moves a JST breakout on the Shield, and the cable exit follows.
  2. They put the OLED on the lid (panel mount site).
  3. `SENS-01` warns about self-heating, so they move the BMP280 into a vented side pocket.
  4. They choose heat-set inserts and export 3MF plus a DXF for an acrylic lid.
- **Professional, diploma project:**
  1. Calibrates two printers and tunes a detent snap with the strain card.
  2. Adds a DIN-rail clip.
  3. Waives `OVH-01` for a cosmetic chamfer, with a written reason.
  4. Ejects a parametric `.scad`, continues in OpenSCAD and puts the section drawings into the thesis.

### 1.5 New teaching formats
1. **10-minute calibration coupon**, generated for *this* project (§6.1).
2. **Fit-first ladder:** 1:1 paper template (free, 1 min, same idea as `export/paper-template.ts`) → coupon (≈ 10 min) → enclosure (hours). Each step shows its cost in time and material: fail fast, fail cheap.
3. **Layer scrubber ("slicer physics lite"):** scrub through the kernel's slices. Regions that overhang more than h·tan θ glow red; regions thinner than 2 lines glow orange.
4. **Technical drawing:** Inkscape-safe SVG sections with ISO hatching and automatic dimensions (wall, gaps, heights), ready for lab reports.
5. **Unfolded net:** every face flattened with its cut-outs. It is the cheapest possible visual (M0, no kernel) and literally the basis of the panel DXFs.
6. **One panel, two processes:** the same panel can be printed or laser-cut (DXF/SVG with kerf), so additive and subtractive manufacturing sit side by side.
7. **Predict, then measure:** the thermal card predicts the temperature rise; the Device workspace's live plotter then logs a BMP280 inside a PLA and a PETG enclosure.
8. **Assembly sequence & mechanical BOM:** an exploded animation with numbered steps ("the joystick cap goes on after the lid"), a fastener list and a printable lab sheet.
9. **Design review:** a printable DFM report with the design fingerprint (which version was printed?) and a peer-review checklist.
10. **Reverse-engineering lab:** students measure a module with calipers, enter its mechanics in `module.json` and watch the enclosure adapt. The results feed the module status tracker.

---

## 2. Integration: Closed Loop, Not an Island

### 2.1 Data flow

```mermaid
flowchart LR
  subgraph PERSIST["Persisted SSOT (.kcomp.json / #cfg=)"]
    HW["Hardware node<br/>board · onboard toggles · modules"]
    SH["ShieldDocument (optional)<br/>kcomp-shield/1"]
    ED["EnclosureDoc: intent only<br/>kcomp-enclosure/1"]
  end
  subgraph DATA["Declarative data (zero-core-edit)"]
    BJ["board.json mechanical<br/>holes · standoffs · bodies · hints"]
    MJ["module.json shieldBridge<br/>physicalMm · hints · panelMount"]
    MC["catalog/mechanics/<br/>connectors · fasteners · materials"]
  end
  subgraph LOCAL["Local only (settingsStore)"]
    PP["Printer and laser profiles<br/>clearance from the coupon"]
  end
  HW --> ASM
  SH --> ASM
  BJ --> ASM
  MJ --> ASM
  ASM["buildAssembly()<br/>kcomp-assembly/1 · base-only or shield"] --> RES
  ED --> RES
  MC --> RES
  PP --> RES
  EL["DerivedWorkspace<br/>current estimate · supply"] --> RES
  RES["resolveEnclosure()<br/>Z solver · cascade · mount sites · orphans"] --> SEM["Semantic DFM<br/>pure · Vitest"]
  RES --> GB["buildEnclosureGraph()<br/>17-node vocabulary · Merkle DAG"]
  RES --> P2D["2D emitters<br/>unfolded net · DXF R12 · SVG"]
  GB --> SCAD["OpenSCAD emitter<br/>.scad"]
  GB --> K["GeometryKernel port<br/>Manifold-3D WASM · Web Worker"]
  K --> MESH["meshes · slices · probes"]
  MESH --> V3D["three.js viewer<br/>X-ray · section · explode · layers"]
  MESH --> GEO["Geometric DFM<br/>judged by pure functions"]
  MESH --> EXP["STL · 3MF writers<br/>pure TS · shared zip"]
  SEM --> COACH["Print Pre-Flight Coach"]
  GEO --> COACH
  COACH -. "quick fix = undoable doc patch" .-> ED
  RES -. "keep-out lens (read-only)" .-> SHV["Shield 2D view"]
```

Every arrow is a plain-data boundary that can be structured-cloned. That property is what made `kcomp-assembly/1` the planned *Seam 2* in decision `8A`; this concept is the consumer `8A` prepared for.

### 2.2 Reactivity in three scenarios
1. **HC-SR04 activated** (K-Comp V2, `onboard_distance`):
   - Its 3D bodies already appear, because bodies carry `onboardId`.
   - With the proposed `onboardId` on `EnclosureFeatureHint`, `board:kcomp-v2:ENC_ULTRASONIC` becomes active. The east wall gets two Ø16 apertures (once the hint is split into two circular hints), cut at the parting plane, and `SENS-02` checks the cones.
   - Deactivating the sensor hides the feature; its override is kept, not orphaned.
   - *Today the hint is not gated, so the window would always be cut.*
2. **Breakout moved on the Shield:**
   - The world features move in the assembly IR, but the key `shield:<partId>:<hintId>` stays the same. The aperture follows, and the user's face-local delta (`du/dv/grow`) moves with it.
   - If the feature lands on another face, `du/dv` are reset with an info issue; `suppress/grow/shape/fit` stay.
3. **Board switched** (K-Comp V2 → ESP32-S3 → TinyArcBuddy):
   - All `board:<oldId>:*` overrides become orphans. They are kept (non-destructive, like the Shield's pin sync), restored when switching back, and listed in the coach with a clean-up fix.
   - The fastening strategy is derived again: holes give bosses, no holes give a cradle.
   - The template stays, unless the user never chose one; then the new board's `enclosureDefaults` apply.

The same inputs (project, data, local profile, pinned kernel) always give a byte-identical graph, `.scad`, DXF and 3MF. Meshes are identical under the pinned kernel version.

### 2.3 Feature identity & resolution cascade

| Key pattern | Example | Source |
| :--- | :--- | :--- |
| `board:<boardId>:<hintId>` | `board:kcomp-v2:ENC_USB_B` | `board.json` `enclosureFeatures` |
| `shield:<partId>:<hintId>` | `shield:p_17:us_transducers` | Footprint and module hints placed on the Shield |
| `module:<instanceId>:<hintId>` | `module:oled-ssd1306#1:oled_win` | Cabled modules at a mount site |
| `tpl:<slot>` | `tpl:lid-joint`, `tpl:vent:west` | Template-generated features |
| `user:<id>` | `user:c3` | Professional custom features |

The cascade, where later layers win: template defaults → board hints → Shield/module hints → physics auto-adjustments → user overrides. Overrides are **relative, face-local deltas**, so they survive when their source moves.

### 2.4 Minimal contract extensions

All extensions are additive and optional; existing consumers are not touched.

```ts
// src/types/mechanical.ts
export type EnclosureFeatureKind =
  | 'side-port' | 'top-window' | 'top-actuator' | 'acoustic' | 'sensor-exposure' | 'rf-keepout' | 'mount-boss'
  | 'heat-source'      // NEW: TO-220 regulators, motor drivers
  | 'cable-exit'       // NEW: JST / screw terminal / Dupont exits: the plug must pass, then strain relief
  | 'service-access';  // NEW: coin cell, SD card, DIP switch, reset; optional by default

export interface EnclosureFeatureHint {
  /* …existing fields (id, kind, accessFace, x/y/zUm, width/heightUm, clearanceUm, label)… */
  readonly shape?: 'rect' | 'rounded-rect' | 'circle' | 'slot';               // default 'rect' (today: rectangles only)
  readonly onboardId?: string;                                                 // like Body3dPrimitive.onboardId
  readonly mating?: { readonly connector: string };                            // id in catalog/mechanics/connectors.json
  readonly cone?: { readonly halfAngleDeg: number; readonly pivotZUm?: IntUm }; // field of view, joystick tilt, viewing angle
  readonly thermal?: { readonly model: 'linear-regulator' | 'fixed'; readonly voutMv?: number; readonly powerMw?: number; readonly thetaJaKPerW?: number };
  readonly optional?: boolean;                                                 // may be suppressed without a warning
}

export interface MechanicalHoleSpec {
  /* …existing… */
  /** Hardware already fitted at this hole (e.g. the K-Comp V2 nylon feet); defines the board's support plane. */
  standoff?: { side: 'bottom' | 'top'; lengthMm: number; thread: 'M2' | 'M2.5' | 'M3'; ends: 'female-female' | 'male-female' };
}

export interface BoardMechanicalSpec {
  /* …existing… */
  enclosureDefaults?: { template?: 'bumper' | 'tray' | 'box' | 'box-panel'; fastening?: 'keep-feet' | 'self-tap' | 'heat-set' | 'captive-nut' | 'cradle' };
}

// module.json shieldBridge (ModuleShieldBridgeSpec)
//   panelMount?: { outwardFace: EnclosureAccessFace; standoffMm?: number; screw?: 'M2' | 'M2.5' | 'M3' }
//   cableExit?:  { connector: string }

// src/types/shield.ts — MechanicalAssemblyIR
//   topology: ShieldMountingTopology | 'base-only'
//   externals?: ReadonlyArray<{ instanceId: string; compId: string; label: string; reason: 'cable-breakout' | 'no-shield' }>

// src/types/project.ts — ProjectNode
//   enclosure?: EnclosureDocV1 | null
```

Data follow-ups, none of which need code:
- **K-Comp V2:** feet as `standoff` on MH1/3/4/6, `heat-source` hints for the regulators, `ENC_ULTRASONIC` split into two gated circles, `mating` ids for the ports.
- **ESP32-S3:** USB-C `mating` ids, cradle as default fastening.
- **TinyArcBuddy:** a `service-access` hint for the coin cell, plus the hole check.
- **Modules:** `panelMount` for a first classroom set.

Synced bundles (TinyArcBuddy) get their data upstream first, so no local drift appears.

The new declarative tables live in `catalog/mechanics/` (schema `docs/schemas/mechanics-v1.schema.json`) and are loaded only by the lazy enclosure chunk. One entry, with illustrative values:

```json
{ "id": "usb-c", "receptacleMm": [8.94, 3.26], "plugOvermoldMm": [12.35, 6.5], "gripMm": 2.0,
  "note": "spec-typical overmold; the coupon's port test calibrates portClearanceUm" }
```

### 2.5 UX embedding: decision

| Option | For | Against |
| :--- | :--- | :--- |
| **A — own workspace** | Works without a Shield: a bare K-Comp V2, TinyArcBuddy, and Beginners (whose preset has `shieldWorkspace: false`). Clean lazy boundary per workspace. Own camera, phases and coach without crowding the Shield's 15-tool rail. Mirrors product development (electronics → PCB → mechanics). | One more tab; needs bridges so users find it |
| **B — 5th phase in Shield** | Close to the layout for Shield users | Impossible without a Shield; bloats the Shield chunk and its LOC budget; couples two lazy engines |
| **C — full UI in both** | Easy to discover | Duplicated state and UI, double maintenance |

**Decision: option A plus a lens.**
- The Shield 2D view gets a read-only *enclosure lens*: inner wall, bosses and lid-plane keep-outs. It is loaded by dynamic import only when its layer toggle is on.
- Deep links connect the two workspaces: "Design enclosure →" in the Shield fabrication phase, "Edit Shield →" in the enclosure's Fit phase.
- Tab order: Hardware · Program · Device · Shield · **Enclosure**.

```text
┌ ① Fit  ② Access  ③ Build  ④ Print ───────────────────────────────── ● ready · ▲ 2 warnings ┐
│ template · knobs (skill-filtered)   │ 3D │ Section │ Net │ Panel │ Plate │  Coach            │
│ feature list (provenance, overrides)│ X-ray · explode · section plane · layers │ physics cards │
└ 3MF · STL · .scad · DXF/SVG · bundle ZIP · coupon · assembly sheet ─────────────────────────┘
```

Degradation ladder. Each rung is still a complete path from design to print:
1. **WebGL + WASM:** the full experience.
2. **WASM without WebGL:** section, net, panel and plate as 2D SVG from kernel slices, and all exports. This matches the Shield, which shows its section view (`#163`) when WebGL2 is missing.
3. **No kernel:** net view, `.scad`, DXF/SVG and semantic DFM. The student's own OpenSCAD renders the STL.

---

## 3. Architecture

### 3.1 Layers and modules

```text
src/types/enclosure.ts            contracts only (0 runtime bytes): doc, derived model, graph, profiles, kernel port, DFM
src/core/assembly/                (R2) base-board assembly lifted from core/shield/assembly-ir.ts; Shield adds its layer
src/core/fab-common/              (R3) zip.ts + vector-font.ts lifted from core/shield/ (shared by Shield and Enclosure)
src/core/enclosure/               LAZY · DOM-free · zero dependencies · each file ≤ 350 LOC
  index.ts                        facade: resolve → graph → emit (never imports the kernel)
  normalize.ts                    normalizeEnclosureDoc(): validate, clamp, drop unknown keys
  frames.ts                       board frame (Y down) → kernel frame (right-handed, Z up); face frames
  z-solver.ts                     interval solver for floor · split plane · lid planes, with explanations
  cavity.ts                       XY cavity from layer outlines, protrusions, mount sites
  resolve.ts · keys.ts            cascade, stable keys, orphan reconciliation → ResolvedEnclosure
  providers/                      one file per EnclosureFeatureKind + board-support, lid-joint, vent, label, dome
  templates/                      bumper · tray · box · box-panel
  graph/                          nodes.ts · builder.ts · canonical-hash.ts (FNV-1a/64, hash-consing)
  emit/                           scad · net-svg · panel-dxf · panel-svg · section-svg · stl · threemf
  physics/                        thermal · snapfit · fits · cones · estimates (formula + values for the cards)
  dfm/                            types · registry · one file per category · preflight.ts (coach orchestrator)
  calibration/coupon.ts · bom.ts  project-specific coupon; fasteners + assembly steps
src/services/geometry/            the only importer of 'manifold-3d'; depends on src/types only
  manifold-kernel.ts              GeometryKernel: evaluate · probes · Merkle cache · cancellation · delete()
  mesh-buffers.ts                 transferable typed-array packing
src/workspaces/views/enclosure/   LAZY UI: index, session-store (undo), skill-capabilities, phases, panels, coach
  kernel.worker.ts · kernel-client.ts   Vite module worker + promise client
  viewer3d/                       three.js (lazy): parts, assembly X-ray, section caps, explode, picking
catalog/mechanics/                connectors.json · fasteners.json · materials.json
```

New rules in `scripts/check-boundaries.mjs`:
1. `[LAZY-BOUNDARY]` `src/core/enclosure/**` may only be imported from itself, from `src/workspaces/views/enclosure/**`, and (for the lens) from `src/workspaces/views/shield/**`. The lens import must be dynamic so the Shield chunk stays at 0 KB.
2. `[LAZY-BOUNDARY]` `manifold-3d` may only be imported in `src/services/geometry/**`, and `src/core/enclosure/**` must not import `src/services/geometry/**`. The semantic pipeline stays WASM-free; the worker composes the two.
3. `[LAZY-BOUNDARY]` `three` is allowed in `src/workspaces/views/*/viewer3d/**`, generalized from the Shield-only rule (R4).
4. Already enforced today: `FORBIDDEN_LAYER_DEPS` keeps `src/services/geometry/` away from core, store and UI. `[HEADLESS+]` gets no new baseline entries.

### 3.2 Pipeline contracts (signatures)

```text
buildAssembly(board, activeOnboard, shield | null, externals)   → MechanicalAssemblyIR  // core/assembly (+ core/shield when a Shield exists)
resolveEnclosure(asm, doc, printer, mech, electrical)           → ResolvedEnclosure     // Z solver, cavity, cascade, mount sites, orphans
runSemanticDfm(resolved, printer)                               → DfmIssue[]            // pure
buildEnclosureGraph(resolved, quality)                          → EnclosureGraph        // hash-consed Merkle DAG
emitScad(graph, resolved) · emitNetSvg(resolved) · emitPanelDxf(resolved, laser) · emitPanelSvg(resolved, laser)
kernel.evaluate(graph, { parts, mesh, probes }, signal)         → KernelResult          // the only WASM stage (worker)
judgeGeometricDfm(resolved, probeResults)                       → DfmIssue[]            // pure; testable with synthetic probes
writeStl(mesh, header) · write3mf(parts, meta)                  → Uint8Array            // pure, deterministic bytes
```

### 3.3 `kcomp-enclosure/1`: persisted intent and derived model

```ts
// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// DOM-Free Enclosure & 3D-Print Contracts (kcomp-enclosure/1 intent, derived model, local profiles)
import type { EnclosureAccessFace, EnclosureFeatureKind, IntUm } from './mechanical';
import type { PointUm } from './shield';

export const ENCLOSURE_SCHEMA_ID = 'kcomp-enclosure/1' as const;

/** `board:<boardId>:<hintId>` | `shield:<partId>:<hintId>` | `module:<instanceId>:<hintId>` | `tpl:<slot>` | `user:<id>` */
export type EnclosureFeatureKey = string;
export type EnclosureTemplateId = 'bumper' | 'tray' | 'box' | 'box-panel';
export type LidJoint = 'friction-lip' | 'screw' | 'detent-snap' | 'slide';
export type BoardFastening = 'keep-feet' | 'self-tap' | 'heat-set' | 'captive-nut' | 'cradle';
export type FitClass = 'press' | 'snug' | 'slide' | 'loose';
export type ApertureShape = 'rect' | 'rounded-rect' | 'circle' | 'slot' | 'teardrop';
export type MaterialId = 'pla' | 'petg' | 'abs-asa' | 'tpu';
export type PartId = 'body' | 'lid' | 'panel' | 'clips' | 'coupon' | 'assembly-ref';

/** Persisted design intent of one ProjectNode. Sparse: an omitted field means "derive" or "template default". */
export interface EnclosureDocV1 {
  readonly schema: typeof ENCLOSURE_SCHEMA_ID;
  readonly template: EnclosureTemplateId;
  readonly params?: EnclosureParams;
  readonly lid?: { readonly joint: LidJoint; readonly fit?: FitClass };
  readonly fastening?: BoardFastening;
  readonly materialIntent?: MaterialId;                                    // a requirement, checked against the local printer
  readonly supply?: { readonly source: 'usb' | 'external'; readonly voltageMv?: number }; // thermal worst case
  readonly overrides?: Readonly<Record<EnclosureFeatureKey, FeatureOverride>>;
  readonly mounts?: Readonly<Record<string, ModuleMountSite>>;             // key: module instanceId
  readonly labels?: ReadonlyArray<EmbossLabel>;                            // M2
  readonly custom?: ReadonlyArray<CustomFeature>;                          // M3, Professional
  readonly waivers?: ReadonlyArray<DfmWaiver>;                             // Professional
}

export interface EnclosureParams {
  readonly wallUm?: IntUm;           // default 4 × nozzle
  readonly floorUm?: IntUm;          // default 5 layers
  readonly lidUm?: IntUm;
  readonly gapUm?: IntUm;            // air around the PCB outline, on top of the printer clearance
  readonly cornerRadiusUm?: IntUm;
  readonly topEdge?: { readonly kind: 'none' | 'chamfer' | 'fillet'; readonly sizeUm: IntUm };
  readonly bottomChamferUm?: IntUm;  // printable bottom edge, elephant-foot relief
  readonly headroomUm?: IntUm;       // above the tallest internal body
  readonly wiringHeadroomUm?: IntUm; // above breadboards and jumper wires
  readonly splitUm?: IntUm;          // pins the parting plane (otherwise derived)
}

/** Face-local delta on top of the derived feature; survives moves of its source. */
export interface FeatureOverride {
  readonly suppress?: boolean;
  readonly duUm?: IntUm;
  readonly dvUm?: IntUm;
  readonly growUm?: IntUm;
  readonly shape?: ApertureShape;
  readonly fit?: FitClass;
  readonly autoAdjust?: false;       // Professional: keep the raw hint geometry
}

export interface ModuleMountSite {
  readonly site: 'inside' | 'panel' | 'outside';
  readonly face?: EnclosureAccessFace;
  readonly uUm?: IntUm;
  readonly vUm?: IntUm;
  readonly rotationDeg?: 0 | 90 | 180 | 270;
}

export interface EmbossLabel {
  readonly id: string;
  readonly text: string;             // vector-font glyphs, hygiene-filtered
  readonly face: EnclosureAccessFace;
  readonly uUm: IntUm;
  readonly vUm: IntUm;
  readonly heightUm: IntUm;
  readonly mode: 'emboss' | 'deboss';
}

export type CustomFeature =
  | { readonly kind: 'cutout'; readonly id: string; readonly face: EnclosureAccessFace; readonly uUm: IntUm; readonly vUm: IntUm; readonly shape: ApertureShape; readonly wUm: IntUm; readonly hUm: IntUm }
  | { readonly kind: 'boss'; readonly id: string; readonly xUm: IntUm; readonly yUm: IntUm; readonly screw: 'M2' | 'M2.5' | 'M3'; readonly fastening: BoardFastening }
  | { readonly kind: 'vent'; readonly id: string; readonly face: EnclosureAccessFace; readonly uUm: IntUm; readonly vUm: IntUm; readonly slots: number; readonly slotWUm: IntUm; readonly slotLUm: IntUm };

/** A documented engineering decision, not an off switch. */
export interface DfmWaiver {
  readonly code: string;             // e.g. 'OVH-01'
  readonly target?: EnclosureFeatureKey;
  readonly reason: string;
}

/** Local manufacturing capability (settingsStore); never in .kcomp.json or #cfg=. */
export interface PrinterProfile {
  readonly id: string;
  readonly label: string;
  readonly nozzleUm: IntUm;          // 400
  readonly layerUm: IntUm;           // 200
  readonly clearanceUm: IntUm;       // sliding fit from the coupon (default 200)
  readonly holeCompUm: IntUm;        // added to hole diameters (default 100)
  readonly pilotUm?: Readonly<Partial<Record<'M2' | 'M2.5' | 'M3', IntUm>>>;
  readonly insertHoleUm?: IntUm;
  readonly portClearanceUm?: IntUm;
  readonly bedUm: { readonly x: IntUm; readonly y: IntUm; readonly z: IntUm };
  readonly material: MaterialId;
  readonly maxOverhangDeg: number;   // 45
  readonly maxBridgeUm: IntUm;       // 15000
  readonly calibratedAt?: string;    // ISO date of the last coupon
}

export interface LaserProfile {
  readonly id: string;
  readonly label: string;
  readonly kerfUm: IntUm;
  readonly sheetUm: IntUm;           // measured, not nominal
  readonly bedUm: { readonly x: IntUm; readonly y: IntUm };
}

// ── derived, never persisted ─────────────────────────────────────────────────────────────
export interface ResolvedEnclosure {
  readonly boardId: string;
  readonly template: EnclosureTemplateId;
  readonly zPlan: ZPlan;
  readonly cavity: { readonly outline: ReadonlyArray<PointUm>; readonly wallUm: IntUm; readonly gapUm: IntUm };
  readonly parts: ReadonlyArray<{ readonly id: PartId; readonly printOrientation: 'as-is' | 'flip-z' | 'lay-flat' }>;
  readonly features: ReadonlyArray<ResolvedFeature>;
  readonly orphans: ReadonlyArray<EnclosureFeatureKey>;
  readonly fasteners: ReadonlyArray<{ readonly spec: string; readonly count: number; readonly step: number }>; // mechanical BOM
  readonly printer: PrinterProfile;  // the values actually used (export metadata)
}

export interface ZPlan {
  readonly floorTopUm: IntUm;
  readonly splitUm: IntUm;
  readonly lidUnderUm: IntUm;
  readonly lidTopUm: IntUm;
  /** Every bound with its reason, rendered as the Z-budget chart (§1.3). */
  readonly bounds: ReadonlyArray<{ readonly plane: 'floor' | 'split' | 'lidUnder' | 'lidTop'; readonly op: '>=' | '<='; readonly valueUm: IntUm; readonly reasonKey: string; readonly source: string }>;
  readonly conflicts: ReadonlyArray<{ readonly plane: string; readonly lowUm: IntUm; readonly highUm: IntUm }>;
}

export interface ResolvedFeature {
  readonly key: EnclosureFeatureKey;
  readonly kind: EnclosureFeatureKind | 'board-support' | 'lid-joint' | 'vent' | 'label' | 'dome' | 'custom';
  readonly provenance: 'template' | 'board' | 'shield' | 'module' | 'user';
  readonly part: PartId;
  readonly face: EnclosureAccessFace;
  readonly aperture?: { readonly shape: ApertureShape; readonly uUm: IntUm; readonly vUm: IntUm; readonly wUm: IntUm; readonly hUm: IntUm; readonly taperDeg?: number };
  readonly openTo?: 'split-plane';   // open notch along the assembly direction
  readonly adjustments: ReadonlyArray<'mating-envelope' | 'teardrop' | 'open-notch' | 'thermal-gap' | 'viewing-taper' | 'fit-compensation'>;
  readonly label: string;
}
```

### 3.4 Derived graph and vocabulary

```ts
export const ENCLOSURE_GRAPH_SCHEMA_ID = 'kcomp-enclosure-graph/1' as const; // derived; exportable as JSON (M3)

export type NodeHash = string;                         // FNV-1a/64 of the canonical node JSON → hash-consed Merkle DAG
export type Vec3Um = readonly [IntUm, IntUm, IntUm];

export type SolidNode =
  | { readonly op: 'box'; readonly size: Vec3Um; readonly center?: boolean }
  | { readonly op: 'cylinder'; readonly h: IntUm; readonly r1: IntUm; readonly r2?: IntUm; readonly segments: number; readonly center?: boolean }
  | { readonly op: 'extrude'; readonly profile: NodeHash; readonly h: IntUm; readonly scaleTop?: number }
  | { readonly op: 'hull' | 'union' | 'difference' | 'intersection'; readonly children: ReadonlyArray<NodeHash> }
  | { readonly op: 'transform'; readonly child: NodeHash; readonly translate?: Vec3Um; readonly rotateDeg?: readonly [number, number, number]; readonly mirror?: readonly [0 | 1, 0 | 1, 0 | 1] }
  | { readonly op: 'tag'; readonly child: NodeHash; readonly feature: EnclosureFeatureKey; readonly label: string };

export type ProfileNode =
  | { readonly op: 'rect'; readonly w: IntUm; readonly h: IntUm; readonly center?: boolean }
  | { readonly op: 'circle'; readonly r: IntUm; readonly segments: number }
  | { readonly op: 'polygon'; readonly points: ReadonlyArray<readonly [IntUm, IntUm]> }
  | { readonly op: 'offset-miter'; readonly child: NodeHash; readonly delta: IntUm }
  | { readonly op: 'hull2d' | 'union2d' | 'difference2d'; readonly children: ReadonlyArray<NodeHash> }
  | { readonly op: 'transform2d'; readonly child: NodeHash; readonly translate?: readonly [IntUm, IntUm]; readonly rotateDeg?: number; readonly mirrorX?: boolean };

export interface EnclosureGraph {
  readonly schema: typeof ENCLOSURE_GRAPH_SCHEMA_ID;
  readonly quality: 'preview' | 'export';
  readonly nodes: Readonly<Record<NodeHash, SolidNode | ProfileNode>>;
  readonly parts: Readonly<Partial<Record<PartId, NodeHash>>>;
  readonly fingerprint: string;                        // embedded in the STL header, 3MF metadata and .scad header
}

/** Port: the only geometry-engine contract; implemented in src/services/geometry/. */
export interface GeometryKernel {
  readonly id: string;                                 // e.g. 'manifold-3d@4.0.0'
  evaluate(graph: EnclosureGraph, request: KernelRequest, signal?: AbortSignal): Promise<KernelResult>;
  dispose(): void;
}
export interface KernelRequest { readonly parts: ReadonlyArray<PartId>; readonly mesh: boolean; readonly probes?: ReadonlyArray<GeometryProbe> }
export type GeometryProbe =
  | { readonly kind: 'stats'; readonly part: PartId }                                // volume, area, genus, status, islands
  | { readonly kind: 'min-gap'; readonly part: PartId; readonly searchUm: IntUm }    // against 'assembly-ref'
  | { readonly kind: 'slice-stack'; readonly part: PartId; readonly stepUm: IntUm }  // overhang and thin-wall physics
  | { readonly kind: 'section'; readonly part: PartId; readonly plane: 'xy' | 'xz' | 'yz'; readonly offsetUm: IntUm };
export interface MeshBuffers { readonly positions: Float32Array; readonly indices: Uint32Array; readonly featureRuns: Uint32Array }
export interface KernelResult {
  readonly meshes: Readonly<Partial<Record<PartId, MeshBuffers>>>;
  readonly probes: ReadonlyArray<{ readonly probe: GeometryProbe; readonly value: unknown }>; // typed per probe kind in the real file
}
```

The vocabulary has 17 node kinds: 9 solid and 8 profile. Each one has the same meaning in both backends:

| Node | Manifold-3D 4.x | OpenSCAD | Notes |
| :--- | :--- | :--- | :--- |
| `box` | `Manifold.cube(size, center)` | `cube(size, center)` | |
| `cylinder` | `Manifold.cylinder(h, r1, r2, segments, center)` | `cylinder(h, r1, r2, center, $fn)` | Explicit segments give identical polygons |
| `extrude` | `CrossSection.extrude(h, 0, 0, scaleTop)` | `linear_extrude(height, scale)` | Draft angles and tapers via `scaleTop` |
| `hull` | `Manifold.hull([...])` | `hull()` | Rounded rectangles, chamfers, stacked fillets |
| Booleans | Batch `union` / `difference` / `intersection` | Same | Cutters overshoot surfaces by 50 µm |
| `transform` | `translate` · `rotate` · `mirror` | Same | Euler X→Y→Z in degrees in both |
| `tag` | `asOriginal()` → `runOriginalID` | `module` + comment | Provenance and picking |
| `rect` · `circle` · `polygon` | `CrossSection.square` · `circle` · `new CrossSection()` | `square` · `circle` · `polygon` | |
| `offset-miter` | `offset(delta, 'Miter')` | `offset(delta = …)` | No round joins: their segmentation differs between the two |
| 2D hull, booleans, transform | `CrossSection` equivalents | Same | |

### 3.5 Resolver internals
- **Frames.** Board coordinates (x east, y south, z up) form a left-handed 3D frame. Feeding them to a right-handed kernel would mirror every part. One function, `toKernel(x, y, z) = (x, −y, z)`, converts them, and all exports use the kernel frame. A golden "chirality" fixture (an asymmetric body plus a label) fails if anything gets mirrored.
- **Z solver.**
  - Every body and feature contributes bounds (`floorTop ≤`, `split ≥`, `lidUnder ≥`, `lidTop ≤`), each with a reason and a source key.
  - Planes snap to the layer grid.
  - An empty interval becomes a conflict issue with ranked fixes: a local dome or pocket, vents, material, supply, or pinned parameters.
  - The same data drives the Z-budget chart (§1.3).
- **XY cavity.**
  - The cavity is the union of all layer outlines (base board, Shield, carrier wings) plus the footprints of bodies that must stay inside, offset by gap + clearance (`offset-miter`).
  - Bodies with `side-port`, `mating` or `sensor-exposure` hints may pierce the walls.
- **Apertures follow the assembly direction.** Every aperture that a body pierces is split at the parting plane:
  - the lower shell's part is extruded up to the split plane, which makes an open notch;
  - the upper shell's part is extruded down to it.

  The board and the lid can then be dropped in vertically. Commercial split enclosures notch their walls at the parting line for the same reason.
- **Fastening strategy.**
  - Holes with a `standoff`: hex locating pockets (anti-rotation) plus hold-down ribs on the upper shell.
  - Holes without one: printed bosses (self-tap, heat-set, captive nut).
  - No holes: cradle clips, or the carrier's holes when a wing-carrier Shield exists.
- **Mount sites.** Cabled modules are placed on faces. Their hints that face `panelMount.outwardFace` become apertures, and their mounting holes become standoff bosses whose height is the distance from panel to PCB.
- **Cones.** Field-of-view, tilt and viewing cones intersect the wall or lid plane and size or taper the aperture. A 45° taper prints without support.

### 3.6 Feature providers (zero-core-edit, compile-time complete)

```ts
export interface EnclosureFeatureProvider<K extends EnclosureFeatureKind = EnclosureFeatureKind> {
  readonly kind: K;
  /** Hint (world/face frame) → resolved feature including physics auto-adjustments; pure. */
  resolve(hint: WorldEnclosureFeature, ctx: ResolveContext): ResolvedFeature | null;
  /** Resolved feature → graph fragments per part (cutters to subtract, solids to add). */
  build(feature: ResolvedFeature, g: GraphBuilder): FeatureGeometry;
}
export const FEATURE_PROVIDERS: { readonly [K in EnclosureFeatureKind]: EnclosureFeatureProvider<K> } = { /* … */ };
```

The exhaustive mapped type means that adding a kind to `EnclosureFeatureKind` fails `tsc` until a provider exists. This is the same compile-time completeness the Structure Patterns already use.

### 3.7 Determinism contract
1. `IntUm` in the document, the derived model and the graph. Values are converted to mm (`/ 1000`) only inside the kernel adapter.
2. Canonical JSON (sorted keys, features sorted by key) hashed with FNV-1a/64 gives the node hashes and the design fingerprint.
3. Explicit segment counts: n = clamp(4·⌈π·d / (4·s)⌉, 16, 128), with s = nozzle for export and 2 × nozzle for preview. OpenSCAD receives the same `$fn`, so the polygon resolution follows the nozzle.
4. Cutters overshoot every surface they cut by 50 µm, so there are no coplanar faces (this also keeps OpenSCAD's preview clean).
5. No time or random inputs. Exports carry the fingerprint, not timestamps: 3MF has no creation date and the ZIP uses fixed DOS times, as in the Shield bundle.
6. The kernel version is pinned exactly. Mesh tests assert properties, not mesh hashes.

### 3.8 Persistence, sharing, undo
- `ProjectNode.enclosure?: EnclosureDocV1 | null`, one per node, so it is ready for multi-node projects.
- The always-loaded persistence code treats the section as an opaque, size-capped object with a schema check. The full `normalizeEnclosureDoc()` runs in the lazy chunk, so the main bundle gains 0 KB.
- Never persisted: resolved features, the graph, meshes and DFM results. Coupon results go into the local printer profile.
- A typical document is 150–600 bytes of JSON before `deflate-raw`, which is irrelevant for the 6 KB `#cfg=` guard (`4A`).
- Profiles never travel with the project. `materialIntent` and `supply` travel as *requirements* and are checked against the local profile (`PRINT-03`, `THERM-*`).
- Undo/redo:
  - The enclosure session store keeps immutable document snapshots. Documents are tiny, so this is simpler than the Shield's command stack.
  - Each pointer gesture is one undo step.
  - The change is committed to `projectStore` when the gesture ends, which fits `#54` C1 (`projectStore.commit`).

---

## 4. Geometry Kernel Decision

### 4.1 Comparison (npm registry, 2026-12-21)

| Criterion | A — Manifold-3D | B — Replicad / OpenCascade.js | C — JSCAD (`@jscad/modeling`) | **D — dual-track (graph → Manifold + emitters)** |
| :--- | :--- | :--- | :--- | :--- |
| Watertight 2-manifold output | ✅ Guaranteed for manifold inputs (the library's core contract) | ⚠️ Exact B-rep; meshes come from tessellation | ❌ BSP booleans can leave T-junctions and slivers on coplanar faces | ✅ Inherited from A |
| Boolean robustness (coplanar faces, many cutters) | ✅ Symbolic perturbation, batch booleans | ✅ / ⚠️ Booleans robust; fillets fail in edge cases | ⚠️ Degrades with feature count | ✅ Plus the overshoot rule |
| Speed (≈ 50–150 cutters) | ✅ Interactive (M1 benchmark) | ⚠️ Initialization takes seconds; slower ops | ⚠️ Slow with many ops | ✅ Plus Merkle cache and cancellation |
| Lazy download | ✅ 602 KB `.wasm` + 87 KB JS (v4.0.0; npm tarball 289 KB) | ❌ Tens of MB (`replicad-opencascadejs` 1.2.1: 48.8 MB unpacked) | ✅ ~1.6 MB unpacked JS, no WASM | ✅ Same as A; emitters ≈ 10–20 KB |
| License vs. PolyForm-NC | ✅ Apache-2.0 (notice in `THIRD_PARTY_LICENSES.md`, including the bundled Clipper2 under BSL-1.0) | ⚠️ LGPL-2.1-only (replaceable separate WASM, notices, source offer) | ✅ MIT | ✅ |
| Fillets / chamfers | ⚠️ Only via hull / offset / Minkowski | ✅ True B-rep fillets | ⚠️ Hull / expand | ✅ Printable subset: chamfers, stacked fillets, rounded rectangles |
| STEP / B-rep | ❌ | ✅ | ❌ | ⚠️ Best effort via FreeCAD's `.scad`/CSG import |
| Headless tests (Node/Vitest) | ✅ | ⚠️ Heavy | ✅ | ✅ The semantic tier needs no WASM at all |
| Maintainability (humans & agents) | ✅ Compact typed API | ❌ Huge OCCT surface | ✅ Simple API | ✅ The 17-node vocabulary is the only geometry API core code touches |
| FDM export (STL/3MF) | ✅ Native triangle meshes | ✅ After tessellation | ⚠️ May need repair | ✅ |
| Code-CAD bridge | ❌ | ⚠️ Replicad JS | ⚠️ JSCAD scripts (niche) | ✅ Readable OpenSCAD + documented graph JSON |
| Maintenance signal | ✅ 4.0.0, published 2026-12 | ✅ replicad 1.2.2 (2026-12); the `opencascade.js` main line was last published 2023-03 | ✅ 2.13.0 (2026-11) | — |

### 4.2 Verdict: Option D, with Manifold-3D as the only bundled kernel
- FDM printing consumes watertight triangle meshes. Exact B-rep buys nothing at a printer resolution of 0.1–0.2 mm, and integer µm already exceed that resolution.
- The pedagogically valuable "real CAD code" comes from the OpenSCAD emitter, not from a heavier kernel. Since 2025, OpenSCAD development snapshots use Manifold as their default backend, so when students render the exported file themselves, it goes through the same boolean engine as the preview. The last stable release (2021.01) still uses CGAL, so the emitted language subset stays 2021.01-compatible.
- OpenCascade would make the download ≈ 70× larger (by unpacked package size) for fillets and STEP, which FDM classes do not need, and LGPL compliance would add work. Pro users who need B-rep can import the `.scad` into FreeCAD, on a best-effort basis.
- The kernel sits behind `GeometryKernel`. A future STEP plug-in (OCCT in a separate lazy chunk) remains possible without touching core; M3 has a decision gate for it.
- Rejected alternatives:
  - `three-bvh-csg` (MIT, 0.0.19): fast visual CSG, but with no watertight guarantee.
  - Bundling OpenSCAD-WASM: GPL licence and large; we emit `.scad` instead.
  - Python code-CAD in Pyodide: a Python runtime plus OCCT, far over budget.
  - Writing our own robust CSG: years of work.

### 4.3 Kernel runtime
- **Worker:** a Vite module worker (`kernel.worker.ts`) runs single-threaded WASM. No SharedArrayBuffer is needed, so no COOP/COEP headers either, which GitHub Pages cannot set. The `.wasm` ships as a hashed local asset, so offline Docker builds keep working.
- **Merkle cache:** each node hash maps to a live Manifold or CrossSection handle, kept in an LRU cache with deterministic eviction and explicit `delete()`. Editing one cut-out recomputes only its path to the root.
- **Cancellation:** Manifold 4's `ExecutionContext` (cancel, progress) aborts stale evaluations while a slider is dragged. The viewer keeps the last good mesh.
- **Quality:** preview uses coarser segments than export, and the quality level is part of every hash. Geometric DFM always runs at export quality, debounced.
- **Picking:** `tag` nodes become `asOriginal()` ids, which reappear as `runOriginalID` in the mesh. Clicking a triangle selects its feature, and DFM issues highlight their faces.
- **Sections:** `trimByPlane` returns closed solids, so wall thickness appears as a solid cap without stencil tricks. `slice(z)` feeds the 2D drawings and the layer scrubber.
- **Probes:** `minGap` (clearance to the assembly bodies), slice stacks (overhang, thin walls), `decompose` (loose pieces), and `volume`, `surfaceArea`, `genus`, `status`.

### 4.4 Exporters (pure TS, deterministic)
- **STL (binary):** one file per part, print orientation applied, units in mm. The 80-byte header holds `kcomp-enclosure/1 <fingerprint> <board>`.
- **3MF:** 3MF Core only, with no slicer-specific extensions (vendor-neutral). One named object per part, build items with plate transforms, `unit="millimeter"`, and `kcomp:`-namespaced metadata (fingerprint, printer summary, DFM status). Packed with the shared zip writer, so CRC golden tests work as for the Shield bundle. All labels are XML-escaped.
- **OpenSCAD:**
  - A header with provenance and printer data, and a `/* [Global] */` Customizer section.
  - One module per feature, named after its feature key, with comments explaining the physics adjustments and an explicit `$fn` on every primitive.
  - The language subset stays compatible with 2021.01.
  - M3 adds affine parameter expressions, so global knobs become real variables: changing `wall` in OpenSCAD keeps cut depths and face frames consistent.

  ```scad
  // K-Comp Configurator · enclosure for K-Comp V2 · template box · fingerprint …
  // Printer "Lab PLA 0.4" · clearance 0.20 mm (calibrated) · one-way export: this file is yours to edit.
  /* [Global] */
  wall = 1.6;  // 4 lines × 0.4 mm
  module port_board_kcomp_v2_ENC_USB_B() { /* USB-B · plug envelope + port clearance · open notch to split plane */ … }
  module body() { difference() { shell_lower(); port_board_kcomp_v2_ENC_USB_B(); /* … */ } }
  body();
  ```
- **DXF R12 (ASCII):** LINE, ARC, CIRCLE and POLYLINE entities; 1 unit = 1 mm; layers `CUT` and `ENGRAVE`. True arcs, not tessellated, with analytic kerf compensation (circle r ± k/2, rounded rectangle w ± k).
- **SVG panels and drawings:** mm `viewBox`, hairline red for cuts and blue for engraving, no `<filter>` (Inkscape-safe).
- **Bundle ZIP:** 3MF, STLs, `.scad`, DXF/SVG and an offline assembly sheet in HTML, like the iBOM.
- **Hygiene:** generated files pass the same text filter as sketches and SVGs: no forbidden vendor or bus terms (AGENTS §2.4), no school names.

---

## 5. Print-DFM Engine

### 5.1 Two tiers, one contract

```ts
export type DfmSeverity = 'error' | 'warning' | 'info';
export type DfmCategory = 'wall' | 'fit' | 'hole' | 'fastener' | 'overhang' | 'connector' | 'access'
  | 'thermal' | 'sensor' | 'rf' | 'assembly' | 'print' | 'laser' | 'data';

export interface PrintDfmRule {
  readonly code: string;                                   // e.g. 'CONN-01'; i18n keys enc.dfm.<code>.{title,explain,formula}
  readonly category: DfmCategory;
  readonly tier: 'semantic' | 'geometric';
  /** Geometric tier only: the questions the kernel must answer. */
  readonly probes?: (r: ResolvedEnclosure) => ReadonlyArray<GeometryProbe>;
  evaluate(ctx: DfmContext): ReadonlyArray<DfmIssue>;      // pure in both tiers
}

export interface DfmIssue {
  readonly id: string;
  readonly code: string;
  readonly category: DfmCategory;
  readonly severity: DfmSeverity;
  readonly params: Readonly<Record<string, number | string>>;
  readonly physics?: { readonly formulaKey: string; readonly values: Readonly<Record<string, number>> };
  readonly target?: EnclosureFeatureKey;
  readonly part?: PartId;
  readonly fix?: DfmQuickFix;
  readonly waived?: boolean;
}

export type DfmQuickFix =                                  // pure doc patches, undoable
  | { readonly kind: 'set-param'; readonly param: keyof EnclosureParams; readonly valueUm: IntUm }
  | { readonly kind: 'override'; readonly target: EnclosureFeatureKey; readonly patch: FeatureOverride }
  | { readonly kind: 'set-lid'; readonly joint: LidJoint }
  | { readonly kind: 'add-vent'; readonly face: EnclosureAccessFace }
  | { readonly kind: 'set-material-intent'; readonly material: MaterialId }
  | { readonly kind: 'open-coupon' };
```

The pattern is "rules ask questions, the kernel answers, rules judge". A geometric rule declares the probes it needs, the worker computes them, and the rule then evaluates the probe results as a pure function. The rule logic can therefore be tested without WASM, using synthetic probe results. The issue shape mirrors `ShieldDiagnosticIssue`, but the core holds only i18n keys and numbers, never English text.

### 5.2 Rule catalog (S = semantic, G = geometric)

| Code | Severity | Tier | Check | Physics / quick fix | M |
| :--- | :--- | :---: | :--- | :--- | :---: |
| `WALL-01` | error | S | Wall or lip < 2 lines | No closed wall → set 4 lines | M0 |
| `WALL-02` | info | S | Wall not ≈ n × nozzle | Gap fill is weak → round to n lines | M0 |
| `WALL-03` | warning | S | Floor or lid < 4 layers | Top/bottom skins → add layers | M0 |
| `WALL-04` | warning | G | A slice region is thinner than 2 lines | Morphological opening of slices → thicken | M1 |
| `FIT-01` | error | S | Cavity gap < printer clearance | The board will not drop in → grow the gap | M0 |
| `FIT-02` | warning | S | Lid fit class does not match the calibrated clearance | Press fit on an uncalibrated printer → snug | M1 |
| `FIT-03` | info | S | Fit-critical features on an uncalibrated printer | → print the coupon | M1 |
| `HOLE-01` | warning | S | Round hole in a vertical wall above the threshold (default 6 mm) | The roof sags → teardrop or flat top (auto) | M0 |
| `HOLE-02` | info | S | Hole Ø < 2 × nozzle | Print a pilot, drill afterwards | M1 |
| `FAST-01` | warning | S | Boss OD < 2.2 × screw d | The boss splits → grow it | M0 |
| `FAST-02` | warning | S | Boss h/OD > 3 without gussets | Layers delaminate in Z → add gussets | M1 |
| `FAST-03` | info | S | Nut pocket or counterbore under a hole | A sacrificial bridge layer is added | M2 |
| `FAST-04` | error | S/G | Screwdriver axis blocked | The tool cylinder hits bodies or the lid → move the boss | M1 |
| `FAST-05` | info | S | Long unsupported PCB span near actuators | The board flexes → support post at a free hole (K-Comp V2 MH2/MH5) | M2 |
| `OVH-01` | warning | G | Unsupported area beyond h·tan θ per layer | → reorient, chamfer, or accept supports | M1 |
| `OVH-02` | info | S | Fillet on an edge that touches the bed | A bed-side fillet overhangs → chamfer | M0 |
| `OVH-03` | warning | S | Embossed text on a surface facing the bed | → deboss or flip | M2 |
| `OVH-04` | warning | S | Spring or cantilever printed upright | Layers cross the root → print flat or use a separate clip | M2 |
| `OVH-05` | warning | S/G | Bridge span > profile limit | → arch, split, or reorient | M1 |
| `CONN-01` | error | S | Aperture < plug envelope + port clearance | "Socket fits, plug doesn't" → grow (auto) | M0 |
| `CONN-02` | error | S | The plug cannot reach full insertion | Recessed connector face + wall too thick → local wall pocket | M0 |
| `CONN-03` | info | S | Cable exit without strain relief, or plug larger than the exit | → zip-tie anchor, larger exit | M2 |
| `ACC-01` | error | S | Top actuator covered | → opening or printed cap | M0 |
| `ACC-02` | error | S | Actuator cone clipped (joystick tilt) | r ≥ r_shaft + h·tan θ + c → grow | M0 |
| `ACC-03` | warning | S | Display window narrower than its viewing cone | w = w_active + 2·d·tan θ → taper | M1 |
| `THERM-01` | warning | S | Dissipation above threshold without vents | P = ΔV·I → add vents | M0 |
| `THERM-02` | warning/error | S | Enclosure surface within d_min of a heat source, compared with the material's softening point | → dome, vents, PETG, USB supply | M0 |
| `SENS-01` | warning | S | Temperature/humidity/pressure sensor shares air with a heat source | Self-heating → vented pocket | M2 |
| `SENS-02` | warning | S | Field-of-view cone clipped by aperture walls | Echoes or occlusion → taper, thinner wall | M1 |
| `RF-01` | warning | S | Metal fastener or insert inside an RF keep-out | Antenna detuning → plastic fastener or move | M1 |
| `RF-02` | warning | S | Conductive material with RF features; radar window outside guidance | → change material or wall thickness | M2 |
| `ASM-01` | error | G | Body intersects the enclosure, or gap < clearance | Exact `minGap` (semantic AABB pre-check) | M1 |
| `ASM-02` | info/error | S | Protruding parts force open notches; a pinned split plane makes insertion impossible | Explains the shape / unpin the split | M0 |
| `ASM-03` | error | G | A printed part consists of loose pieces | `decompose() > 1` → connect or split | M1 |
| `PRINT-01` | error | S | Part exceeds the bed in print orientation | → rotate, or split (M3) | M0 |
| `PRINT-02` | info | G | Mass and time estimate (ranges) | V·ρ, V / Q | M1 |
| `PRINT-03` | warning | S | `materialIntent` not met by the active profile | → switch profile or material | M1 |
| `LASER-01` | warning | S | Web between cut-outs < 1.5 × sheet thickness | The sheet cracks → spread the cut-outs | M2 |
| `LASER-02` | info | S | Kerf or sheet thickness not calibrated | → measure | M2 |
| `DATA-01` | info | S | Mechanical data missing or suspicious | → measure and contribute | M0 |

### 5.3 Coach behavior and rule quality
- **Status:** `ready | warnings | blocked`, with the same semantics as the Shield Pre-Flight Coach. A `blocked` export needs an explicit confirmation; Beginners get the explanation and the fixes first.
- **Presentation:** Beginners see a plain title and a fix button. Intermediate and Pro users also see the physics card with formula and values (`physics/*.ts`). Every issue links to its 3D faces and feature.
- **Quality gates for each rule:**
  - at least one failing and one passing fixture;
  - i18n keys present in EN, DE and SQ;
  - **fix convergence:** applying the issue's `fix` to the fixture removes that issue without introducing a new error.

---

## 6. Calibration Coupon & Lasercut Hybrid

### 6.1 The 10-minute coupon

The coupon is generated from the active project: the board's `mating` connectors, the chosen fastening and the board's hole pattern.

```text
┌───────────────────────────────────────────────────────────────────────────────────┐
│ A clearance ladder  ▢.10 ▢.15 ▢.20 ▢.25 ▢.30  + break-off key                     │
│ B port test wall    each mating type of this board × 3 (+0.2 / +0.4 / +0.6 mm)    │
│ C fastener row      pilots (e.g. M3 2.4–2.7) · insert holes (3.9–4.1) · nut +.1/+.2/+.3 │
│ debossed labels (vector font) · fingerprint · ≈ 80 × 30 × 5 mm · ≈ 10–15 min       │
└───────────────────────────────────────────────────────────────────────────────────┘
D optional thin hole-pattern frame (board-sized, ≈ 0.6 mm): pins at the board's holes → lay the real PCB on it
```

Procedure:
1. Print the coupon.
2. Test it with the real key, cable, screw, insert, nut and PCB.
3. Tap the results in a dialog. This updates the local profile (`clearanceUm`, `holeCompUm`, `pilotUm`, `insertHoleUm`, `portClearanceUm`) and sets `calibratedAt`, and `FIT-03` disappears.

The physics card explains:
- why holes shrink (polygon chords, over-extrusion, inward bulge);
- why Z behaves differently from XY;
- why the first layer spreads.

Coupon v2 (M2) adds snap and heat-set insert tests.

### 6.2 Lasercut hybrid (`box-panel`, M2)
- **Construction:** a printed tray with a rebate whose depth is the *measured* sheet thickness plus clearance. The panel is screwed into bosses or clamped by a printed bezel.
- **Same features:** the panel is a derived part built from the same resolved features as the box: OLED window (or none, with clear acrylic), button and joystick holes, and engraved single-line labels from the vector font.
- **Export:** DXF R12 and SVG with analytic kerf compensation, using a local laser profile (kerf, measured sheet thickness).
- **Physics:** kerf is the "nozzle width" of subtractive manufacturing, and nominal sheets vary by tenths of a millimetre, so they must be measured. The rules are `LASER-01/02`.
- **No laser?** The same panel prints as a flat part.

---

## 7. Quality Gates & Tests

| Suite | Level | What it proves |
| :--- | :--- | :--- |
| `enclosure-resolver.test.ts` | Pure | Goldens per board and template (K-Comp V2 tray/box, ESP32-S3 box with and without wing carrier, TinyArcBuddy box); orphan and override reconciliation; the three reactivity scenarios |
| `enclosure-zsolver.test.ts` | Pure | Interval tables, including the K-Comp V2 lid conflict; layer-grid snapping |
| `enclosure-graph.test.ts` | Pure | Canonical JSON and hash stability; vocabulary exhaustiveness; no coplanar cutters |
| `enclosure-scad.test.ts` | Pure | Golden `.scad`; the 2021.01-compatible subset; hygiene filter |
| `enclosure-dfm.test.ts` | Pure | Failing and passing fixture per rule; fix convergence; i18n keys present |
| `enclosure-export.test.ts` | Pure | STL layout; 3MF zip, XML and escaping; deterministic CRC; DXF entities and kerf |
| `enclosure-kernel.test.ts` | Node + WASM | `status() === 'NoError'`, expected genus and piece count, volume tolerance, min-gap ≥ clearance, chirality fixture, cancellation, no leaked handles |
| `enclosure-hints-contract.test.ts` | Pure | Every board and module hint is valid (on a face, inside the outline, known connector, known onboard id). Auto-discovered, so new modules need no test edits |
| `scripts/enclosure-scad-parity.mjs` (local, optional) | OpenSCAD CLI | Development-snapshot render vs. Manifold: volume ±0.5 %, genus, bounding box |

The standard gates still apply to every iteration: `npm run check:arch`, `npm run i18n:check`, the relevant `npx vitest run …` suites and `npm run build`.

---

## 8. Maintainability

### 8.1 Zero-core-edit recipes

| Task | Touch only | Verification |
| :--- | :--- | :--- |
| Add a board | `board.json` mechanical: holes with `standoff`, bodies, hints, `enclosureDefaults` | Hints contract; resolver golden (generated with `-u`) |
| Add or update a module | `module.json` hints, `panelMount`, `cableExit` | Hints contract |
| Add a connector, fastener or material | One entry in `catalog/mechanics/*.json` | Schema + contract test |
| New feature kind | Type union + 1 provider file + i18n keys (+ rules) | `tsc` exhaustiveness forces the provider |
| New template | 1 file in `templates/` + registry row | Resolver goldens |
| New DFM rule | 1 rule in `dfm/<category>.ts` + fixtures + i18n | DFM table test |
| New code-CAD target | A `GraphEmitter` in core, or a tool outside the repo that reads the documented graph JSON | Golden |

### 8.2 Prerequisite refactors (separate, behavior-preserving iterations)
- **R1 — `#54` (C3):** a self-contained `WorkspaceDescriptor` (`featureKey`, `load()`), so adding `enclosure` is one descriptor row instead of new switches in `shell.ts`.
- **R2:** lift the base-board half of `buildMechanicalAssemblyIR` into `src/core/assembly/` with the topology `base-only`. `core/shield/assembly-ir.ts` then adds the Shield layer on top.
- **R3:** lift `export/zip.ts` and `vector-font.ts` from `src/core/shield/` into `src/core/fab-common/`, shared by Shield and Enclosure.
- **R4:** extract the studio stage (lights, camera presets, disposal) from `shield/viewer3d/index.ts` into a shared lazy kit, and generalize the `three` boundary rule.

### 8.3 Agent and human ergonomics
- All contracts live in one file (`src/types/enclosure.ts`). Providers and rules are small, single-purpose files: target ≤ 350 LOC; the 450 soft / 550 hard ratchet applies.
- **Goldens as documentation:** `src/__tests__/__golden__/enclosure/<board>.<template>.{resolved.json,scad}` lets humans and agents read the behavior without a browser.
- New docs: a `docs/howto/model-enclosure-hints.md` playbook, an "Enclosure hints" column in `SHIELD_MODULES_STATUS.md`, and Task → Files rows in `ARCHITECTURE.md`.

### 8.4 Clean eject
1. Delete `src/core/enclosure/`, `src/services/geometry/` and `src/workspaces/views/enclosure/`.
2. Remove the descriptor row, the `enclosureWorkspace` flag and the `manifold-3d` dependency.
3. Run `node scripts/i18n-tool.mjs unused --strict`, which lists the orphaned keys.

`ProjectNode.enclosure` stays as an opaque pass-through, so documents keep loading and round-trip unchanged. The data hints in board and module files remain harmless.

---

## 9. Milestones

| M | Theme | Deliverables | Acceptance | New dependencies |
| :--- | :--- | :--- | :--- | :--- |
| **M0** | Contract, headless pipeline, OpenSCAD path | R1–R3; types and schemas; resolver (bumper / tray / box with friction lip); Z solver; providers for the 7 existing kinds plus board support; graph; literal `.scad`; net SVG; semantic DFM v0 (16 rules); board data; a preview-gated minimal workspace (knobs, feature list, coach, net, download) | `.scad` files for the three boards render in OpenSCAD 2021.01 and in a development snapshot; a K-Comp V2 tray print fits the real board; `npm run check` green; other chunks unchanged | none |
| **M1** | Interactive 3D, geometric DFM, STL/3MF, calibration | Kernel adapter, worker, Merkle cache, cancellation; viewer (R4) with X-ray, section caps, explode, picking, plate; drawing view and layer scrubber; STL / 3MF / bundle ZIP; printer profiles and coupon v1; geometric rules; skill tiers, phases, EN/DE/SQ | Kernel suite green; benchmark cold < 300 ms / incremental < 50 ms on a reference school laptop (measured manually, not in CI); coupon → profile → enclosure fits on the first print (K-Comp V2, TinyArcBuddy); degradation ladder verified | `manifold-3d` (D1) |
| **M2** | Lids, fasteners, panels, labels, cabled modules | Screw, detent and slide lids; flat-printed clips; sacrificial bridges; coupon v2; mount sites and cable exits; first `panelMount` module set; auto-labels (like auto-silkscreen `#76`–`#79`); `box-panel` with DXF/SVG and laser profile; remaining thermal, sensor and RF rules; Shield lens; mechanical BOM and assembly sheet | Three reference builds printed and assembled (K-Comp V2 with an acrylic top, TinyArcBuddy handheld, ESP32-S3 node with a vented sensor pocket); full rule catalog with fixtures | none |
| **M3** | Custom features, accessories, multi-part, code-CAD bridge | Pro custom features and waivers; keyhole wall mount, TS35 DIN-rail clip, cable glands; planar split with alignment pins; parametric `.scad` (affine expressions, Customizer); documented graph JSON; decision gate for a STEP plug-in | Parity script green on all fixtures; custom features survive hardware edits | none (STEP only on explicit demand) |

Proposed release mapping (D8): M0 ships behind `previewWorkspaces`, independently of the Program workspace; M1 = `v0.7.0`; M2 = `v0.7.x`; M3 = `v0.8.0`.

---

## 10. Anti-Goals (what we deliberately do not build)
- **No general-purpose CAD:** no sketcher, no constraint solver, no history tree of arbitrary operations, no "fillet any edge", no B-rep in core.
- **No slicer:** no G-code, no support generation, no printer control, and no slicer-vendor settings inside 3MF (3MF Core only, vendor-neutral).
- **No import or round-trip:** no STL, STEP or SCAD import. The `.scad` export is a one-way eject.
- **No simulation beyond transparent estimates:** no FEM and no CFD. Heat and strain are labelled first-order estimates and show their formulas.
- **No freeform styling:** no mesh sculpting and no multi-material painting; at most one color per part.
- **No print-in-place mechanisms** (hinges, living hinges) before M3: they depend on tight, printer-specific tolerances.
- **No multi-board enclosures:** one enclosure per `ProjectNode`. Boards without mechanical data get no enclosure; `DATA-01` explains what is missing.
- **Nothing heavy or remote:** no bundled OpenSCAD-WASM, no OCCT in core, no server-side rendering, no cloud.
- **No curated vendor printer profiles:** generic presets plus the student's own calibration.
- **No hygiene exceptions** in generated files (AGENTS §2.4).

## 11. Open Decisions (before M0)

| # | Decision | Recommendation |
| :--- | :--- | :--- |
| **D1** | Add `manifold-3d` (Apache-2.0, ≈ 0.69 MB raw, lazy) as a dependency for M1 (AGENTS §2.5) | Approve for M1 with an exact version pin; M0 needs no new dependency |
| **D2** | Workspace id, name, icon and feature-flag defaults | `enclosure` / "Enclosure · Gehäuse" / `enclosureWorkspace`. Preview-gated during M0; after the M1 classroom test, on for all three presets (Beginners see bumper, tray and box only) |
| **D3** | Where the printer profile lives | Local `settingsStore`, like compile servers. The project only carries `materialIntent` and `supply`. Teachers can import and export a class profile as JSON |
| **D4** | Prerequisite refactors R1–R4 | Each as its own behavior-preserving iteration, before M0 (R1–R3) and before M1 (R4) |
| **D5** | Contract extensions (§2.4), including additive bumps of the `board-v1` and `module-v1` schemas and upstream data for synced bundles | Approve as optional fields; one data PR per board |
| **D6** | `.scad` style | Literal in M0–M2, affine-parametric in M3 |
| **D7** | Classroom defaults | PLA, 0.4 mm nozzle, 0.2 mm layers; keep-feet / M3 self-tap; heat-set as an Intermediate option; ABS/ASA hidden for Beginners |
| **D8** | Roadmap slot | M0 as a preview side track, M1 as `v0.7.0` |
| **D9** | Language of generated comments | English (stable diffs); labels follow the UI locale |
| **D10** | Format of the data tables | JSON in `catalog/mechanics/` with a schema (teachers can extend it), rather than typed TS constants |

## 12. Risks & Mitigations

| Risk | Mitigation |
| :--- | :--- |
| Manifold API churn (4.0 was just released) | The adapter is the only importer; exact version pin; kernel property suite; an upgrade touches one file plus the suite |
| WASM memory leaks (explicit `delete()`) | LRU with deterministic eviction; handle-count test; worker restart above a threshold |
| Low-end laptops and Chromebooks | Worker plus cancellation, preview quality, the 2D degradation ladder, no SharedArrayBuffer |
| Hint data quality (wrong mm means a failed print) | Hints contract tests, the coupon's hole-pattern frame, `DATA-01` infos, a tracker column |
| Drift between SCAD and Manifold | Closed vocabulary, explicit segments, no round offsets, local parity script |
| Scope creep toward a full CAD tool | Anti-goals, the capability matrix, and a provider registry instead of free modeling |
| Estimates taken as exact truth | Ranges, formulas and "estimate" labels, plus the predict-then-measure experiment |
| Classroom safety (soldering iron for inserts, ABS fumes) | Heat-set inserts and ABS hidden for Beginners; safety notes on the assembly sheet |
