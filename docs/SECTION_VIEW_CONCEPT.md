# Shield Section View: Concept

> **Status:** Built up to `SV-4` (2026-12-25): the two checks (`SV-1` = `#157`, `SV-2` = `#156`), the section engine (`SV-3` = `#161`) and the linked view (`SV-4` = `#163`) are in the app. `SV-7` is open · geometry of the prototype from `k-comp-configurator@a94ae27` · decisions in §9
> **Scope:** What replaced the *2.5D Stack-Up* view of the Shield workspace, and two checks for the pre-flight. §2 describes the app before that.
> **Prototype:** [`mockups/section-view/`](./mockups/section-view/README.md). Open its `index.html` in a browser. It uses real geometry from the app and computes everything live.
> **Related:** [`ENCLOSURE_3D_PRINT_CONCEPT.md`](./ENCLOSURE_3D_PRINT_CONCEPT.md) (#80, section slider, refactoring `R2`) · [`BACKLOG.md`](./BACKLOG.md) #101 (measuring the K-Comp V2)

## 1. Answer in Short

- **Split view: yes, on two conditions.** The side view has to be a real section instead of silhouettes, and the two views have to be linked. Today's drawing next to the plan would only show the clutter twice.
- **Slider through the board: yes.** The useful one moves a vertical cut through both boards. Horizontal slices are a good second slider. A 2-layer board has only a few heights worth stopping at, so that slider snaps to them.
- **What is not cut stays visible in grey.** The whole stack stands behind the cut as a pale side view. It does not move while the coloured cut runs through it, so nobody loses sight of the Shield.
- **What came up on the way: two faults the app did not report** (§2.2). Both checks need no new view, so they came first and are done (`#156`, `#157`).

**Feedback on the first prototype, built in (maintainer, 2026-12-25):**

| Feedback | Change |
| :--- | :--- |
| Where the ruler does not point, the Shield and the rest should stay visible in grey or another pale colour, across and lengthwise. | Grey side view behind the cut (§4.1) |
| "Does the current get there?" is not needed. | Cut along the current, voltage strip and the switch for milled boards are gone. `SV-5` is dropped. |
| No guessing games. "Didactic" means easy to use. | Guess first, copper lens and the comparison with today's view are gone. `SV-6` is dropped, §4.2 is new. |

## 2. Findings Today

### 2.1 The view

| Finding | Where |
| :--- | :--- |
| All 245 bodies of the K-Comp V2 are drawn on top of each other as silhouettes. A real section hits 9 to 11 of them (median, across and lengthwise) and 23 at most. | `stackup-view.ts` |
| It is not a section. Copper, vias, holes, pins and leads are missing, so it cannot answer whether something touches. | `stackup-view.ts` |
| Nothing reacts: no zoom, hover or selection. All pointer and touch handlers stop unless the view is 2D. | `interaction.ts`, `touch-controller.ts` |
| The fix button of a 3D collision, "Inspect in 2.5D Stack-Up", only switches the view. It does not show where the collision is. | `session-routing.ts` (`switch-view-stackup`) |
| Labels end after 12 characters. The view name, the axis names and the collision texts are English in every language. | `toolbar-template.ts`, `preflight-coach.ts`, `assembly-ir.ts` |
| The view is also the fallback when WebGL2 is missing, so its successor must work without WebGL. | `viewer3d-host.ts` |

### 2.2 Two faults that nobody reported

Both are reported since `#156` and `#157`. This is how it was before:

Test project: preset `env_station`, compact Shield, an LED with 330 Ω on D9, completely routed. The app reported 0 errors and 0 collisions.

1. **A lead inside a capacitor.** The app lets leads end 0.9 mm below the Shield (`THT_LEAD_BELOW_MM`). R1 stands exactly above C11, whose metal can reaches the underside of the Shield in the model (11.0 mm). The lead is 0.9 mm too long: the Shield does not seat, or D9 touches the can. Leads and solder tips are not bodies in `kcomp-assembly/1`, so the collision check could not see them.
2. **A trace that cannot be soldered.** A milled board has no copper in its holes. If the trace arrives on the side where the plastic of a header or socket covers the pad, there is no joint. In an auto-routed `lab-cnc-mill` version of the same project (three nets stayed open for lack of space), 7 of the 18 through-hole joints in use were affected. Pre-flight did not mention them.

## 3. Options

| Option | Gain | Verdict |
| :--- | :--- | :--- |
| Tidy up today's silhouettes (depth filter, labels, zoom) | Less clutter, still no answer about contact | Not enough |
| Plan and today's side view side by side | Clutter twice | No |
| **Plan and real section, linked, with a movable cut** | Answers "does it fit?" with a number and a place | **Core, `SV-4`** |
| **Everything else in grey behind the cut** | The Shield never disappears, and it is clear where the cut is | **In `SV-4`** |
| **Horizontal slices with snapping** | Explains layers, holes and lead tips | **Second slider in `SV-4`** |
| Cut along the current | Shows a net as one unrolled strip | Dropped (§1) |
| Clipping plane in the 3D viewer | Impressive, but copper of 35 µm stays invisible and WebGL is required | Later, same plane (`SV-7`) |
| Oblique "2.5D" projection | Bodies hide each other again | No |
| Editing inside the section | High effort; the 2D canvas does this better | No |

## 4. The Concept: One Cut, Two Linked Views

```text
┌ Section A–A ───────────────────────── (B) ┐   grip B: height of the plan
│ cut: coloured and hatched · rest: grey    │
├ Plan, or section B–B ──────────────── (A) ┤   grip A: position of the cut
│ same scale, same horizontal axis          │
└───────────────────────────────────────────┘
```

- **Each view carries the slider of the other one.** Line A–A in the plan decides what the section shows. Line B–B in the section decides at which height the plan is cut.
- **Both views line up.** They share scale and horizontal axis, with the section above the plan as in a technical drawing. A pin stands exactly above its pad. For a lengthwise cut the sheet turns by 90°, so this stays true.

### 4.1 One rule for the picture: colour is cut, grey is not

| | Cut by the line | Not cut |
| :--- | :--- | :--- |
| Section A–A | own colour, hatched, dark outline, strong name | pale side view: Shield in blue-grey, K-Comp in neutral grey, pale name |
| Plan at height B–B | own colour, hatched | below the cut as pale as today, above it only a thin outline |

- **The grey picture stands still.** It is the stack seen in the direction of the arrow at A and does not depend on the position of the line. Only the coloured cut moves.
- **It is a correct side view, not a pile of outlines.** What is nearer covers what is behind it, the pins of a header form one strip, and a name appears only where its part can be seen. This keeps it calm, unlike today's view.
- **It also shows what lies in front of the cut.** A strict section drawing leaves that out. Here the Shield would then vanish as soon as the line has passed it.
- **It shows everything the line can reach.** What lies outside this range is outside the plan as well.

### 4.2 Getting to a place

| Way | Effect |
| :--- | :--- |
| Drag grip A, or anywhere in the plan | Moves the cut. It snaps to tight spots, pin rows and vias. |
| Drag grip B | Changes the height. It snaps to the heights that occur in the design, up to eleven, such as "copper top" or "lead tips". |
| Mouse wheel | Leafs through the slices: over the section in steps of 0.5 mm, stopping at the places worth a look, over the plan from one height to the next. |
| Click or tap a grey part | The cut jumps into this part. |
| List of tight spots, *Previous*, *Next* | Jumps to the next place worth a look. |
| Keyboard | Arrows 0.1 mm, with Shift 1 mm, Page Up/Down for the next stop, Home/End for the ends. |

The part under the pointer gets the same frame in both views, and its name.

### 4.3 The answer: does it fit?

- The smallest gap of the current cut is measured automatically and named: "Lead of R1 ↔ C11, −0.9 mm".
- A list shows the tight spots of the whole Shield, and a coloured ribbon beside grip A marks where they are. Findings of the pre-flight coach use the same jump ("Show in section").
- An optional map colours the plan by air gap. This is what "2.5D" really means: one height per place.
- A short list names the layers at the marked spot with their thickness: "board 1.6 mm, copper 35 µm, air 2.3 mm, fuse F1". It is also the text version of the picture for screen readers.

## 5. Skill Levels

All levels see the same picture and the same colours. Beginners get grip A, the grey parts, the gap and the list. Grip B, the map and the layers appear from Intermediate on (`SV-D6`).

## 6. What Is Exact and What Is Not

The view must say this where it matters, not only in this table.

| Quality | Data |
| :--- | :--- |
| Exact | outlines, holes, pads, traces, vias, pours; header sizes from the data sheet |
| Typical | copper 35 µm (1 oz), hole plating 25 µm |
| Assumed | lead length 0.9 mm; heights on the K-Comp V2, above all the capacitors at 11.0 mm (`#101`) |
| Unknown | copper on the base board (the app has only a picture of it) |

## 7. The Two New Checks

Both are done (`#157`, `#156`). They belong to the pre-flight and work without the view.

**Lead clearance (`SV-1`).** Leads, solder tips and parts on the bottom of the Shield are compared with the bodies below.
- Below 0 mm: error. Below 0.5 mm: warning. The text says that the height is a model value.
- Only things the user can move count. The bare board above C1, C9, C11 and C12 (0 mm in the model) is no finding, otherwise every compact Shield would show four warnings. This can change after `#101`.
- On a carrier the DevKit lies above the parts, so the same limits apply the other way round (`#159`): each part of the carrier against the PCB of the DevKit and what sits on its underside.

**Solder access on unplated boards (`SV-2`).** The connectivity check gets a rule for boards without plated holes:

| Joint | Covered by plastic | Can be soldered |
| :--- | :--- | :--- |
| Base-board header | bottom | top |
| Module socket, cable header | top | bottom |
| Axial part | – | both sides |
| Via | – | only with a wire or a rivet |

- A net that is open under this rule is an error under `lab-cnc-mill`, with place and repair. Vias are listed as "needs a wire".
- The routing assistant should attach traces on the side that can be soldered. Otherwise the check reports what the app itself has routed.

## 8. Architecture

```text
kcomp-assembly/1 (boards, bodies) ─┐             ┌─► section (cut line → faces) ────┐
traces, vias, pads, pours ─────────┼─► solids ───┼─► side view (grey silhouettes) ──┼─► SVG
header stack, leads, solder tips ──┘             └─► air gap (tight spots, SV-1) ───┘
```

- **Core (done, `#161`, `#163`):** `src/core/shield/section/` with `solids.ts`, `intervals.ts`, `section.ts`, `side-view.ts`, `plan.ts` (horizontal cut), `stops.ts` and `air-gap.ts`, DOM-free. For each solid the engine computes on which stretch of the cut line it is hit and between which heights. On a carrier `headroom.ts` finds the worst place of each part (`#159`). All files except `solids.ts`, `stops.ts`, `air-gap.ts` and `headroom.ts` know nothing about Shields, so they can move to `src/core/assembly/` with `R2` of #80 and serve the enclosure's section slider.
- **View (done, `#163`):** `src/workspaces/views/shield/section/`, loaded on first use like the 3D viewer, as SVG without WebGL. It replaced `stackup-view.ts` and also stands in where WebGL2 is missing. The grey picture is drawn once per direction and size; only the cut is drawn again while the line moves.
- **Shared header stack (done, `#161`):** `src/core/shield/header-stack.ts` holds `computeMatingHeaderLayout()` and the boxes of all pins, sockets and joints, also below modules. 3D view and section read them from there, and a test compares what both draw.
- **Entry points for the view:** `buildShieldSolids()` once per change of the design, then `computeSection()` for each position of the line, `computeSideView()` once per direction, `computeGapAlongCut()` for the gap of the cut, `buildAirGapMap()` with `findTightSpots()` for the list, the ribbon and the map.
- **What differs from the prototype:** the side view sorts by the real depth at each place. The prototype sorts by the nearest point, so a part beside a round body could cover it by mistake. Leads and joints have the size that `#157` checks, and on milled boards the joints follow `#156`.
- **Limits:** the map reads the middle of each cell (0.5 mm). An overlap narrower than half a cell can be missed, such as a pin just under the edge of the Shield; the cut itself is exact, and so is the list of tight spots on a carrier, which needs no map (`#159`). Parts turned by odd angles are drawn as they stand, and the collision check compares the same solids (`#187`, `#188`).
- **State:** session only (`viewMode: 'section'`, direction, position, height). No schema change, nothing in projects, share links or undo.
- **Words:** a part has the same name in the picture, the list and the coach. `≈` stands before every length that depends on a model value, and the reading says which one. The position of the line has the unit of the grid like the pointer in 2D; heights and gaps are in mm like the texts of the coach.
- **Touching:** up to 0.05 mm of gap or overlap counts as touching and is shown as 0. The copper alone is 35 µm thick, and no height is known that well.
- **No new dependency.**

**Measured with the prototype:**

| What | Result |
| :--- | :--- |
| Cut faces against independent point sampling | 15.4 million comparisons, 0 differences |
| Side view against lines of sight | 23,323 lines, 0 differences |
| One section | 0.1–0.2 ms (median, Node) |
| Frame while dragging the line | 1.2–2.6 ms median, 7.6 ms maximum (Chrome, development PC) |
| Frame while dragging the height | 3.7–8.2 ms median, 14.4 ms maximum |
| Code size | engine 7 KB, view 13 KB (gzip, not minified) |

**Measured with the engine in the core** (Node, development PC, the routed test project with 790 solids; median of 60 runs, slowest in brackets): one section with its gap 0.4 ms (2.9), side view 1.2 ms (6.1), map with tight spots 1.6 ms (8.1).

**Accessibility and small screens:**
- Every grip is a `role="slider"` with a spoken value. Grips and buttons measure at least 44 px.
- Hatching, words and numbers carry the meaning, never colour alone. Movement stops with `prefers-reduced-motion`.
- On a phone (390 × 844) both views fit on the screen one above the other. A finger on the picture scrolls the page; only the grips drag. The mouse wheel does the same: it leafs only where the page itself cannot scroll.

**Tests:** point sampling and lines of sight run in Vitest for a plug-in Shield, a milled board and a carrier, and the two faults of §2.2 are fixtures (`shield-section-sampling.test.ts`, `shield-section.test.ts`). The horizontal cut has its own sampling test (`shield-section-plan.test.ts`). View tests cover grips, keys, the click on a grey part and the jump from a finding (`shield-section-view.test.ts`). The mobile audit opens the view at every size (`shield-section`).

## 9. Stages and Decisions

The working names become ticket numbers when the maintainer accepts them (next free number: see [`BACKLOG.md`](./BACKLOG.md)).

| Step | Content | Size | Needs | Done when |
| :--- | :--- | :--- | :--- | :--- |
| `SV-1` ✓ (`#157`) | Lead clearance check | S | – | R1 above C11 is reported with place and gap |
| `SV-2` ✓ (`#156`) | Solder access on unplated boards, routing assistant uses the free side | M | – | The demo under `lab-cnc-mill` reports each covered joint; a fresh auto-route has none that could be avoided |
| `SV-3` ✓ (`#161`) | Section engine and side view in the core | M | – | Both sampling tests green, engine free of DOM and Shield specifics |
| `SV-4` ✓ (`#163`) | Linked section view replaces 2.5D, "Show in section" | L | `SV-3` | §4 works with mouse, touch and keyboard in EN/DE/SQ; `stackup-view.ts` is gone |
| `SV-7` | Same plane as a clipping plane in 3D and for the enclosure | M | `SV-4`, #80 `R2` | Plane stays in place when the view changes |

`SV-5` (cut along the current) and `SV-6` (guess first, tasks) are dropped, see §1.

| ID | Decision | Result |
| :--- | :--- | :--- |
| `SV-D1` | Replace the 2.5D view or add a fourth one? | Decided: replace. The views are `2D`, `3D` and `Section`. |
| `SV-D2` | Name | Decided: *Section*, *Schnitt*, *Prerje*. |
| `SV-D3` | What comes first? | Decided: the checks `SV-1` and `SV-2`. They find real faults and need no new view. |
| `SV-D4` | When does a board count as unplated? | Under `lab-cnc-mill`. `custom` counts as plated until it gets its own switch. |
| `SV-D6` | What do beginners see? | Decided: the same picture with fewer controls (§5). |

**Risks:**
- *Wrong heights look convincing in a precise drawing.* The view marks model values with `≈`. Still open: `#101` for the capacitors.
- *Grey gets too loud or too faint.* Looked at on a screen in both themes; the look on a projector is still open.
- *Two geometries.* The section must use the same constants as the 3D viewer. A test compares both header stacks. Open: the pins of a cable header (`#162`).

## 10. Prior Art and Sources

The search was short (2026-12-25), so "not found" is no proof.

- **Section views in PCB tools:** Altium has a 3D section view with planes along the axes ([3D view](https://www.altium.com/documentation/altium-designer/pcb/3d-view)) and sections in drawings ([Board Section View](https://www.altium.com/documentation/altium-designer/draftsman-board-section-view?version=20)). For KiCad I found only a third-party bridge to Blender ([Kileidoscope](https://forum.kicad.info/t/kileidoscope-open-source-real-time-interactive-kicad-to-blender-bridge-flex-pcb-ims-pcb-support/71755?page=2)).
- **Unplated holes:** makers describe the same problem with covered pads ([through holes without plating](https://www.scribd.com/document/501266428/ThroughHoleNoPlating), [double-sided boards](https://www.instructables.com/Double-sided-PCBs-with-a-laser-cutter)).
- **Plating thickness:** 20 to 25 µm on average, depending on the class ([IPC-6012 overview](https://jlcpcb.com/blog/ipc-6012-standards), secondary source).

## 11. Seen on the Way

Not part of this concept, not examined further:
- At 1440 × 900 in German, the view switch covers the buttons at the end of the command line in 2D.
- The routing assistant sometimes left 0.19 mm where the rule asks for 0.20 mm (fixed with `#156`).
