# How To: Model a Physical 2D/3D Breakout Module for the Shield Editor

Use this playbook to upgrade any external breakout module under `catalog/modules/<id>/` to an exact physical 2D Shield footprint, scale-accurate `module.svg` artwork, and a realistic, lightweight Three.js 3D model (with automatic support for **Socket**, **Direct Solder**, and **Cable Breakout** modes — **zero Shield core or 3D viewer code edits required**).

> **Progress Tracker:** See [`../SHIELD_MODULES_STATUS.md`](../SHIELD_MODULES_STATUS.md) for the list of completed modules (currently `34 / 50`) and the prioritized backlog of remaining modules.

---

## Files Touched per Module

1. `catalog/modules/<id>/module.svg` — scale-exact top-view artwork (used in Hardware Workbench **and** projected onto the 3D PCB top face)
2. `catalog/modules/<id>/module.json` — synchronized `pinAnchors` + declarative `shieldBridge.physicalMm` block
3. `src/__tests__/shield-3d.test.ts` — add 1 entry to the alignment regression table (`cases[]`)
4. `docs/SHIELD_MODULES_STATUS.md` — move module from pending to completed table

---

## Step 1 — Gather Real Breakout PCB Dimensions

Measure a physical board (or check its mechanical drawing) using a **board-centered coordinate system** where `(0, 0)` is the exact geometric center of the breakout PCB (`+X` right, `+Y` down):

- **Outline:** `widthMm`, `heightMm`, `thicknessMm` (usually `1.6`), `pcbColorHex` (e.g. `#1d4ed8` blue, `#5b21b6` purple, `#0f172a` matte black, `#166534` green).
- **All physical header pins (`pins[]`):**
  - Include **every physical through-hole pad** on the PCB — even non-wired or optional ones (`3V3`, `CSB`, `SDO`, `NC`) so the Shield footprint and 3D pin rows match the real board 1:1.
  - Use exact `2.54 mm` pitch (multiples of `2.54 mm`, e.g. `-3.81, -1.27, +1.27, +3.81` for a centered 4-pin row; `-6.35, -3.81, -1.27, +1.27, +3.81, +6.35` for 6 pins). A board with a `2.0 mm` header (HLK-LD2450) sets `"headerPitchMm": 2.0` (see the quick-reference below); the module validator rejects pins closer than the pitch.
  - Order pins in the **physical header order** (Pin 1 first with `"pin1": true`) — **Cable Breakout** automatically reuses this exact order so students can plug a straight 1:1 Dupont ribbon cable without crossing wires.
- **Mounting holes (`mountingHoles[]`):** exact `(xMm, yMm)` centers and `drillMm` (`2.0` / `2.2` for M2, `2.5` for M2.5, `3.0` / `3.2` for M3). The 3D viewer extrudes real open holes through the PCB mesh at these coordinates.
- **Key 3D top components (`topBodies3d[]`):** 3–8 lightweight boxes/cylinders (sensor can, main IC, LDO regulator, screw terminal, display bezel, SMD caps) in **micrometers (`µm`)** relative to the PCB center, with `zUm: 0` sitting flush on top of the module PCB.

---

## Step 2 — Pick One Exact Uniform SVG Scale (`px/mm`)

> **Golden Rule (Zero Pin Drift):** If `module.svg` is stretched differently in X and Y, or pads are placed by hand instead of exact `2.54 mm × scale`, the 3D through-hole pins will miss the SVG copper pads. Always derive **every** SVG coordinate from one uniform scale `S` (`scalePxPerMm`).

- Compact breakouts (`10–18 mm`): use **`S = 10.0 px/mm`** (e.g., `bmi160`, `bmp280`, `aht10`).
- Small-to-medium breakouts (`18–21 mm`): use **`S = 7.5` to `8.0 px/mm`** (e.g., `gy302`, `vl53l1x`, `tcs34725` = `8.0`, `max30102` = `7.5`).
- Medium breakouts (`22–34 mm`): use **`S = 5.4` to `6.5 px/mm`** (e.g., `oled-ssd1306` = `5.4`, `ina219` = `6.4`, `hx711` = `6.5`) so the card stays crisp inside the Hardware Workbench `viewBox` (`~160–185 px`).

Choose the SVG board center `(cx, cy)` inside `viewBox = [vbW, vbH]` (leaving ~10–15 px margin around the PCB for pins/labels) and compute every coordinate mechanically:

```text
pcbW   = widthMm  * S
pcbH   = heightMm * S
cropX  = cx - pcbW / 2
cropY  = cy - pcbH / 2

svgCropRect = { x: cropX, y: cropY, w: pcbW, h: pcbH }

For every pin (xMm, yMm):
  svgPinX = cx + xMm * S
  svgPinY = cy + yMm * S
  pinAnchors[pin.id] = [round1(svgPinX), round1(svgPinY)]

For every mounting hole (xMm, yMm, drillMm):
  svgHoleX = cx + xMm * S
  svgHoleY = cy + yMm * S
  svgHoleR = (drillMm / 2) * S
```

---

## Step 3 — Update `catalog/modules/<id>/module.svg`

- Keep the exact `viewBox="0 0 <vbW> <vbH>"` matching `module.json`'s `"viewBox"`.
- Draw the rounded PCB `<rect x="cropX" y="cropY" width="pcbW" height="pcbH" rx="..." />`.
- Place every copper pad ring + dark drill circle at the exact `(svgPinX, svgPinY)` computed above (`r ≈ 0.85 × S` for gold pad, `r ≈ 0.48 × S` for drill).
- Place every mounting hole ring + dark drill circle at `(svgHoleX, svgHoleY)`.
- **Hygiene guards (enforced by CI):**
  - Zero `<filter>` elements (Inkscape-safe).
  - Zero `<script>`, `on*=`, or `javascript:` URIs.
  - Zero `"Arduino"` text labels.
- **Display tip (OLED / TFT):** Keep the crisp screen graphics inside `module.svg` and model only a **4-sided hollow bezel frame** in `topBodies3d` (as in `oled-ssd1306`) so the SVG screen artwork stays clearly visible in 3D instead of being covered by a solid box.

---

## Step 4 — Add `shieldBridge.physicalMm` in `catalog/modules/<id>/module.json`

Update `"pinAnchors"` for all electrical pins in `pins[]` using the exact `[svgPinX, svgPinY]` values from Step 2, and add/update `"shieldBridge"`:

```json
"shieldBridge": {
  "defaultMode": "socket-on-shield",
  "physicalMm": {
    "widthMm": 11.5,
    "heightMm": 15.2,
    "thicknessMm": 1.6,
    "maxHeightMm": 13.84,
    "standoffHeightMm": 8.5,
    "pcbColorHex": "#5b21b6",
    "svgCropRect": { "x": 21.5, "y": 13, "w": 115, "h": 152 },
    "pins": [
      { "id": "VCC", "xMm": 4.45, "yMm": -6.35, "pin1": true, "role": "vcc" },
      { "id": "GND", "xMm": 4.45, "yMm": -3.81, "role": "gnd" },
      { "id": "SCL", "xMm": 4.45, "yMm": -1.27, "role": "io" },
      { "id": "SDA", "xMm": 4.45, "yMm":  1.27, "role": "io" },
      { "id": "CSB", "xMm": 4.45, "yMm":  3.81, "role": "nc" },
      { "id": "SDO", "xMm": 4.45, "yMm":  6.35, "role": "io" }
    ],
    "mountingHoles": [
      { "xMm": -3.0, "yMm": -5.0, "drillMm": 2.5 },
      { "xMm": -3.0, "yMm":  5.0, "drillMm": 2.5 }
    ],
    "topBodies3d": [
      {
        "shape": "box",
        "xUm": -4750, "yUm": -1250, "zUm": 0,
        "widthUm": 2500, "depthUm": 2500, "heightUm": 950,
        "colorHex": "#cbd5e1", "label": "Sensor Can"
      },
      {
        "shape": "cylinder",
        "xUm": 0, "yUm": 0, "zUm": 0,
        "diameterUm": 2200, "heightUm": 1200,
        "colorHex": "#94a3b8", "label": "Screw"
      }
    ]
  }
}
```

### Coordinate & Unit Quick-Reference

| Field | Unit | Origin / Meaning |
| :--- | :---: | :--- |
| `pins[].xMm`, `yMm` | `mm` | Pin center relative to PCB center (`+X` right, `+Y` down) |
| `mountingHoles[].xMm`, `yMm` | `mm` | Hole center relative to PCB center |
| `topBodies3d[]` (`shape: "box"`) | `µm` | `xUm`, `yUm` = **top-left corner** (`(centerMm - sizeMm/2) * 1000`); `zUm: 0` = PCB top surface |
| `topBodies3d[]` (`shape: "cylinder"`) | `µm` | `xUm`, `yUm` = **cylinder center**; `diameterUm`, `heightUm`; `zUm: 0` = PCB top surface. Lying cylinders (`axis: "x"` / `"y"`): `heightUm` is the length, `zUm` the lowest point, and they rise by `diameterUm` |
| `topBodies3d[]` `zUm < 0` | `µm` | Exception only for a part that wraps the carrier (WH148 rear cover behind its pertinax board); other rear-side parts are not modeled |
| `topBodies3d[]` `notIn3dView` | — | `true` for a real body that the 3D view leaves out, so that the artwork of `module.svg` shows there (glass of the OLED inside its bezel). Section and collision check know it. They take the room between the bodies for free, so do not leave a gap where the real module is solid |
| `standoffHeightMm` | `mm` | Height of the female socket strip on the Shield, `8.5` (`4.3` for a `2.0 mm` header). The core derives the module PCB height from it (`modulePcbBottomMm` in `src/core/shield/module-footprint.ts`): flat = socket + male-header insulator = `11.04 mm` (`2.0 mm`: `4.3 + 2.0 = 6.3 mm`); `solder-on-shield` drops the socket, so the insulator sits on the Shield (`2.54 mm`; `2.0 mm`) |
| `headerPitchMm` | `mm` | Optional, flat modules only: `2.54` (default) or `2.0`. Selects the header family in `src/core/shield/pin-headers.ts` for socket, insulator and pin size and heights: `2.54` = BKL 10120921 header on the `8.5 mm` socket; `2.0` = Würth 62000821821 socket (`4.3 mm` high, `2.0 mm` per position) and the SMD male header of the HLK-LD2450 manual (insulator `2.0`, mating end `4.0`, pin `0.5 mm` square, no lead or solder fillet on the module top). It also sets the Shield pads (`HeaderSeries.pad`): `2.54` = `1.75 mm` copper / `Ø1.0 mm` drill, `2.0` = `Ø1.50 mm` / `Ø0.90 mm` (Würth hole), so neighbouring pads keep the `0.45 mm` Lab-CNC clearance (`0.50 mm` at `2.0 mm`); a pin's `drillMm` overrides the drill. The `lab-cnc-mill` annular ring (`0.45 mm`) is a via rule and does not apply to these pads (`#118`) |
| `maxHeightMm` | `mm` | `standoffHeightMm + insulator (2.54 / 2.0) + thicknessMm + tallestTopBodyMm` (used for the section view & Z-collisions); upright modules: PCB bottom edge (see below) `+ heightMm`. Without `pins` the part of this height above the PCB is drawn as one plain block |
| `defaultMode` | — | Next to `physicalMm`: mount mode of a new module, one of those below |
| `mountModes` | — | Optional, next to `physicalMm`: all mount modes that the module can have (`socket-on-shield`, `solder-on-shield`, `cable-breakout`). Without it a module with `pins` has all three, and one without `pins` only the cable, so set it only for an exception. Sync, inspector and coach read the list from `moduleMountModes` in `src/core/shield/mount-modes.ts` |
| `mountStyle` | — | Optional. `"flat"` (default, straight header) or `"upright"` (PCB stands on a 90° bent header, see below) |
| `uprightLeads` | — | Optional, upright modules only. `"right-angle"` (default, 90° pin header) or `"straight"` (straight leads in the PCB mid-plane, e.g. the bare WH148 pot) |

> **Reference Examples:**
> - Dual-row breakout with NC gap: `catalog/modules/bmi160/`
> - Compact 6-pin vertical row: `catalog/modules/bmp280/`
> - Compact 4-pin bottom row: `catalog/modules/aht10/`
> - Display with hollow 3D bezel: `catalog/modules/oled-ssd1306/`
> - Breakout with 5.08 mm screw terminal & cylinders: `catalog/modules/ina219/`
> - Optical sensor with flat emitter/receiver window bodies: `catalog/modules/vl53l1x/`, `catalog/modules/max30102/`
> - Dual-header board (MCU + load-cell header inset between 4 corner holes), DIGITAL module forced to `socket-on-shield`: `catalog/modules/hx711/`
> - Upright module on a 90° bent header (`mountStyle: "upright"`): `catalog/modules/hc-sr04/`; off-center header incl. an unwired duplicate pin (`role: "nc"`) and a lying coil (`cylinder` with `axis: "x"`): `catalog/modules/rf433-rx/`
> - Non-2.54 mm header (rear SMD 2×4 at 2.0 mm pitch, 4 NC pins, `"headerPitchMm": 2.0` on a `4.3 mm` socket) and a 45°-rotated IC modeled as a 4-sided cylinder (`"sides": 4`, `diameterUm` = diagonal): `catalog/modules/ld2450/`
> - LED lying over the PCB edge (3D body outside the outline, drawn above the crop in the card): `catalog/modules/ir-tx/`; unconnected middle header pin: `catalog/modules/buzzer-passive/`
> - Bare component without a breakout PCB (WH148 16 mm pot): pertinax track board as carrier, standing upright on its straight solder lugs (`"uprightLeads": "straight"`), hex nut (`"sides": 6`), rear cover via a negative `zUm`: `catalog/modules/potentiometer/`

### Upright Modules (`mountStyle: "upright"`)

Some breakouts are not plugged in flat but stand perpendicular to the Shield on a 90° bent pin header (e.g. the HC-SR04 with its transducers pointing sideways). Model them exactly like a flat module (top-view `module.svg`, `pins`, `mountingHoles`, `topBodies3d` in module coordinates) and add `"mountStyle": "upright"`. The Shield core then derives the standing geometry (`src/core/shield/module-footprint.ts`):

- **One header row:** all `pins` must share one `yMm` (enforced by the module validator). The footprint puts that row on `Y = 0`.
- **Facing north:** the component side faces north (`-Y`), so pad X is mirrored (`-xMm`). The PCB back face sits `1.27 mm` in front of the header row.
- **Height:** the 90° header (KiCad `PinHeader_1xNN_P2.54mm_Horizontal`: hole → insulator `1.50`, insulator `2.54`, mating end `6.00 mm`) rests its insulator on the socket, so the header row sits `standoffHeightMm + 2.54 + 1.50` above the Shield and the PCB bottom edge `(heightMm / 2 − row yMm)` lower (HC-SR04: `11.14 mm`, RF433 boards: `11.24 mm`; direct solder: the same minus the `8.5 mm` socket). Set `maxHeightMm` = that edge `+ heightMm`.
- **Straight leads** (`"uprightLeads": "straight"`): the leads run in the PCB mid-plane straight into the socket, so the PCB stands centred on the pad row with its bottom edge on the socket (`8.5 mm`; on the Shield when soldered directly) and there is no 90° header bar; `maxHeightMm = standoffHeightMm + heightMm`.
- **Bodies:** `topBodies3d` are rotated onto the vertical PCB automatically (Z-axis cylinders become north-pointing `axis: "y"` cylinders). Do not pre-rotate them.
- **Enclosure hints:** give `enclosureFeatures` in the standing footprint frame (socket mode), e.g. a `sensor-exposure` window with `accessFace: "north"` at the outer body plane.
- Mounting holes stay in the vertical PCB (3D only); they are not drawn on the Shield silkscreen and do not snap standoffs.

---

## Step 5 — Register in the Automated Alignment Guard & Tracker

1. Add one row to `cases` in `src/__tests__/shield-3d.test.ts` (under `'maintains exact SVG-to-3D pin alignment...'`):
   ```ts
   { id: '<module-id>', expectedPads: <totalPhysicalPins>, pinMap: { VCC: '5V', GND: 'GND', ... } }
   ```
   This automatically verifies:
   - uniform `px/mm` aspect ratio (`|scaleX - scaleY| < 0.02`),
   - every `pinAnchors[id]` matches the projected 3D pin center within **`0.15 px`**,
   - exact synced pad count and valid 3D meshes in both **Socket** and **Direct Solder** modes.
2. Move the module to the **Completed Modules** table in [`../SHIELD_MODULES_STATUS.md`](../SHIELD_MODULES_STATUS.md).

---

## Step 6 — Verify & Visual Check

Run the targeted checks first, then the full gate:

```bash
npx vitest run src/__tests__/integrity.test.ts src/__tests__/shield-3d.test.ts
npm run check
```

Finally, do a quick 30-second visual sanity check in the browser (`npm run dev`):
1. **Hardware Workbench:** Verify wires still attach cleanly to the updated `pinAnchors` on the module card (including after right-click `90°` rotation).
2. **Shield 2D:** Verify all physical pads + mounting hole rings + pin names match the real PCB.
3. **Shield 3D**, in each mount mode that the inspector offers:
   - **Sockel (`socket-on-shield`):** Through-hole gold pins + solder fillets pierce the exact center of every SVG pad; mounting holes are punched cleanly; `topBodies3d` sit directly over their SVG silkscreen footprints.
   - **Direkt verlötet (`solder-on-shield`):** Module drops cleanly onto the low-profile header spacer (`2.54 mm`; `2.0 mm` for `headerPitchMm: 2.0`).
   - **Kabel (`cable-breakout`):** Centered `1×N` header with plugged Dupont connector and color-coded jumper wires in physical pin order.
