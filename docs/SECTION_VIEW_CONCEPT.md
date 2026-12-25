# Shield Section View: Concept

> **Status:** Draft for maintainer review, 2026-12-25 · concept and clickable prototype, no app code · snapshot `k-comp-configurator@a94ae27` · decisions `SV-D1`–`SV-D6` open (§9)
> **Scope:** What replaces the *2.5D Stack-Up* view of the Shield workspace, and two checks that today's pre-flight does not have.
> **Prototype:** [`mockups/section-view/`](./mockups/section-view/README.md). Open its `index.html` in a browser. It uses real geometry from the app and computes everything live.
> **Related:** [`ENCLOSURE_3D_PRINT_CONCEPT.md`](./ENCLOSURE_3D_PRINT_CONCEPT.md) (#80, section slider, refactoring `R2`) · [`BACKLOG.md`](./BACKLOG.md) #101 (measuring the K-Comp V2)

## 1. Answer in Short

- **Split view: yes, on two conditions.** The side view has to be a real section instead of silhouettes, and the two views have to be linked. Today's drawing next to the plan would only show the clutter twice.
- **Slider through the board: yes.** The useful one moves a vertical cut through both boards. Horizontal slices are a good second slider. A 2-layer board has only a few heights worth stopping at, so that slider snaps to them.
- **What is new: the cut can follow the current.** The straight line bends into a net and shows the whole way as one unrolled strip: pin, header, solder joint, trace, hole, part and back to GND, with the voltage below it. I found no PCB tool that does this (§10).
- **What came up on the way: two faults the app does not report today** (§2.2). Both can be checked without any new view, so they should come first.

## 2. Findings Today

### 2.1 The view

| Finding | Where |
| :--- | :--- |
| All 245 bodies of the K-Comp V2 are drawn on top of each other as silhouettes. A real section hits 9 to 11 of them (median, across and lengthwise) and 23 at most. | `stackup-view.ts` |
| It is not a section. Copper, vias, holes, pins and leads are missing, so it cannot answer whether something touches or connects. | `stackup-view.ts` |
| Nothing reacts: no zoom, hover or selection. All pointer and touch handlers stop unless the view is 2D. | `interaction.ts`, `touch-controller.ts` |
| The fix button of a 3D collision, "Inspect in 2.5D Stack-Up", only switches the view. It does not show where the collision is. | `session-routing.ts` (`switch-view-stackup`) |
| Labels end after 12 characters. The view name, the axis names and the collision texts are English in every language. | `toolbar-template.ts`, `preflight-coach.ts`, `assembly-ir.ts` |
| The view is also the fallback when WebGL2 is missing, so its successor must work without WebGL. | `viewer3d-host.ts` |

### 2.2 Two faults that nobody reports

Test project: preset `env_station`, compact Shield, an LED with 330 Ω on D9, completely routed. The app reports 0 errors and 0 collisions.

1. **A lead inside a capacitor.** The app lets leads end 0.9 mm below the Shield (`THT_LEAD_BELOW_MM`). R1 stands exactly above C11, whose metal can reaches the underside of the Shield in the model (11.0 mm). The lead is 0.9 mm too long: the Shield does not seat, or D9 touches the can. Leads and solder tips are not bodies in `kcomp-assembly/1`, so the collision check cannot see them.
2. **A trace that cannot be soldered.** A milled board has no copper in its holes. If the trace arrives on the side where the plastic of a header or socket covers the pad, there is no joint. In an auto-routed `lab-cnc-mill` version of the same project (three nets stayed open for lack of space), 7 of the 18 through-hole joints in use were affected. Pre-flight did not mention them. In the prototype, the way of the LED back to GND is interrupted twice.

## 3. Options

| Option | Gain | Verdict |
| :--- | :--- | :--- |
| Tidy up today's silhouettes (depth filter, labels, zoom) | Less clutter, still no answer about contact or connection | Not enough |
| Plan and today's side view side by side | Clutter twice | No |
| **Plan and real section, linked, with a movable cut** | Answers "does it fit?" with a number and a place | **Core, `SV-4`** |
| **Horizontal slices with snapping** | Explains layers, holes and lead tips | **Second slider in `SV-4`** |
| **Cut along the current** | Answers "does the current get there?" and makes the circuit visible as a loop | **`SV-5`** |
| Clipping plane in the 3D viewer | Impressive, but copper of 35 µm stays invisible and WebGL is required | Later, same plane (`SV-7`) |
| Oblique "2.5D" projection | Bodies hide each other again | No |
| Editing inside the section | High effort; the 2D canvas does this better | No |

## 4. The Concept: One Cut, Two Linked Views

```text
┌ Section A–A ───────────────────────── (B) ┐   grip B: height of the plan
│ cut faces hatched, true scale             │
├ Plan, or section B–B ──────────────── (A) ┤   grip A: position of the cut
│ same scale, same horizontal axis          │
└───────────────────────────────────────────┘
```

- **Each view carries the slider of the other one.** Line A–A in the plan decides what the section shows. Line B–B in the section decides at which height the plan is cut.
- **Both views line up.** They share scale and horizontal axis, with the section above the plan as in a technical drawing. A pin stands exactly above its pad. For a lengthwise cut the sheet turns by 90°, so this stays true.
- **Only what is cut is filled and hatched.** Things up to 8 mm behind the cut are faint outlines. Everything else is gone.
- **The slider knows the interesting places.** A coloured ribbon beside the grip marks tight spots. The grip snaps to tight spots, pin rows and vias, and *Next spot* jumps through them.

### 4.1 Question 1: "Does it fit?"

- The smallest gap of the current cut is measured automatically and named: "Lead of R1 ↔ C11, −0.9 mm".
- A list shows the tight spots of the whole Shield. A click moves the cut there. Findings of the pre-flight coach use the same jump ("Show in section").
- An optional map colours the plan by air gap. This is what "2.5D" really means: one height per place.

### 4.2 Question 2: "Does the current get there?"

- The user picks a net or clicks a trace. The straight cut line bends into the way of the current, and the section is unrolled into one strip.
- The way goes through two-pin parts. The LED example is one closed loop: D9 → R1 → D1 → GND.
- A marker rides along. Every station names its resistance, and a second strip shows the voltage at the same place: 5 V, −2.9 V at R1, −2.1 V at D1, 0 V.
- **Manufactured or milled:** one switch removes the copper from the holes. Joints that cannot be soldered turn into red crosses, the LED goes dark, and the text says how to repair it.

### 4.3 Copper lens

At true scale, 35 µm of copper is a third of a pixel. The lens stretches the height around the Shield and compresses the air. The ruler stretches with it and the caption states the factor (about 44× in the prototype at 1440 px), so the distortion is never hidden.

### 4.4 Core sample

A short list names what lies on top of each other at the marker, with thickness: "Copper 35 µm, board 1.6 mm, air 2.3 mm, fuse F1". It is also the text version of the picture for screen readers.

## 5. Teaching

| Typical difficulty | What the view does |
| :--- | :--- |
| Reading section drawings | Students move the line themselves and see the section change. Pins and pads line up. |
| "Top and bottom are connected anyway" | The current has to pass a hole. Without plating it stops there. |
| "The current is used up in the resistor" | The current is the same at every station; only the voltage falls. |
| No feeling for size | Copper lens and core sample put 35 µm next to 1.6 mm. |
| Finding a fault with the multimeter | Without current nothing drops at R1. The voltage is still there before the break and gone behind it. |

**Predict, then look.** *Guess first* hides the section and asks for the tightest spot. Only after a tap does the section appear, with the gap at the guess and at the real spot.

**Skill levels** change the depth, not the questions:

| | Beginner | Intermediate | Professional |
| :--- | :--- | :--- | :--- |
| Does it fit? | gap, list, guess first | + grip B, core sample, map | + copper lens, free angle |
| Does the current get there? | LED loop with voltages | + resistances, manufactured or milled | + temperature rise (IPC-2221) |

**What the research supports.** In three experiments, people trained with interactive cross-section animations did significantly better than the control group. The transfer to untrained figures was limited, and the author recommends such animations above all together with verbal instruction and physical models (Cohen 2011). So the view teaches how to read these boards, not spatial ability in general, and the real Shield belongs on the desk next to it.

## 6. What Is Exact and What Is Not

The view must say this where it matters, not only in this table.

| Quality | Data |
| :--- | :--- |
| Exact | outlines, holes, pads, traces, vias, pours; header sizes from the data sheet |
| Typical | copper 35 µm (1 oz), hole plating 25 µm, contact 20 mΩ, LED 2.1 V |
| Assumed | lead length 0.9 mm; heights on the K-Comp V2, above all the capacitors at 11.0 mm (`#101`) |
| Unknown | copper on the base board (the app has only a picture of it), so the way starts and ends at its headers |
| Simplified | in a copper pour the current spreads; the view draws the shortest way |

## 7. The Two New Checks

**Lead clearance (`SV-1`).** Leads, solder tips and parts on the bottom of the Shield are compared with the bodies below.
- Below 0 mm: error. Below 0.5 mm: warning. The text says that the height is a model value.
- Only things the user can move count. The bare board above C1, C9, C11 and C12 (0 mm in the model) is no finding, otherwise every compact Shield would show four warnings. This can change after `#101`.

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
kcomp-assembly/1 (boards, bodies) ─┐
traces, vias, pads, pours ─────────┼─► solids ─► section (cut line → faces) ─► SVG
header stack, leads, solder tips ──┘      ├────► air gap (tight spots, SV-1)
                                          └────► current path (stations, SV-2)
```

- **One engine for every cut.** A cut is a polyline. For each solid the engine computes on which stretch of the line it is hit and between which heights. Straight cuts and the way of a current use the same code.
- **Core:** `src/core/shield/section/` with `solids.ts`, `intervals.ts`, `section.ts`, `air-gap.ts` and `current-path.ts`, DOM-free. `intervals.ts` and `section.ts` know nothing about Shields, so they can move to `src/core/assembly/` with `R2` of #80 and serve the enclosure's section slider.
- **View:** `src/workspaces/views/shield/section/`, loaded on first use like the 3D viewer, as SVG without WebGL. It replaces `stackup-view.ts`. The new functions stay below the branch limit of `#150`.
- **Shared header stack:** the pure `computeMatingHeaderLayout()` moves from `viewer3d/mating-headers.ts` into the core, so 3D view and section cannot drift apart.
- **State:** session only, as today (`viewMode: 'section'`, question, direction, position, height, net). No schema change, nothing in projects, share links or undo.
- **No new dependency.**

**Measured with the prototype:**

| What | Result |
| :--- | :--- |
| Engine against independent point sampling | 14.8 million comparisons, 0 differences |
| One section | 0.1–0.4 ms (median, Node) |
| Frame while dragging the line | 1.4 ms median, 2.2 ms maximum (Chrome, development PC) |
| Frame while the marker rides along | 5.7 ms median, 13.8 ms maximum |
| Code size | engine 11 KB, view 19 KB (gzip, not minified) |

**Accessibility and small screens:**
- Every grip is a `role="slider"` with a spoken value, arrow keys and Page Up/Down for the next spot. Grips and buttons measure at least 44 px.
- Crosses, words and numbers carry the meaning, never colour alone. Movement stops with `prefers-reduced-motion`.
- On a phone (390 × 844) both views fit on the screen one above the other. A finger on the picture scrolls the page; only the grips drag.

**Tests:** the point-sampling test moves into Vitest. The two faults of §2.2 become fixtures. View tests cover grips, keys and the jump from a finding. The mobile audit gets the new view.

## 9. Stages and Decisions

The working names become ticket numbers when the maintainer accepts them (next free number: `#154`).

| Step | Content | Size | Needs | Done when |
| :--- | :--- | :--- | :--- | :--- |
| `SV-1` | Lead clearance check | S | – | R1 above C11 is reported with place and gap |
| `SV-2` | Solder access on unplated boards, routing assistant uses the free side | M | – | The demo under `lab-cnc-mill` reports each covered joint; a fresh auto-route has none that could be avoided |
| `SV-3` | Section engine in the core | M | – | Point-sampling test green, engine free of DOM and Shield specifics |
| `SV-4` | Linked section view replaces 2.5D, "Show in section" | L | `SV-3` | §4.1 works with mouse, touch and keyboard in EN/DE/SQ; `stackup-view.ts` is gone |
| `SV-5` | Cut along the current | M | `SV-2`, `SV-4` | §4.2 works for every routed net |
| `SV-6` | Guess first, tasks, section as a figure on the lab sheet | S | `SV-4` | One worksheet per question |
| `SV-7` | Same plane as a clipping plane in 3D and for the enclosure | M | `SV-4`, #80 `R2` | Plane stays in place when the view changes |

| ID | Decision | Recommendation |
| :--- | :--- | :--- |
| `SV-D1` | Replace the 2.5D view or add a fourth one? | Replace: `2D`, `3D`, `Section`. |
| `SV-D2` | Name | *Section*, *Schnitt*, *Prerje* (SQ to be confirmed). |
| `SV-D3` | What comes first? | The checks `SV-1` and `SV-2`. They find real faults and need no new view. |
| `SV-D4` | When does a board count as unplated? | Under `lab-cnc-mill`. `custom` counts as plated until it gets its own switch. |
| `SV-D5` | Does the current path ship with the first version of the view? | No, directly afterwards. `SV-4` is useful on its own. |
| `SV-D6` | Do beginners see both questions? | Yes, with less detail (§5). |

**Risks:**
- *Wrong heights look convincing in a precise drawing.* Finish `#101` for the capacitors, and mark model values in the view.
- *Too many controls.* Two questions, each with one grip and one list. Map and lens stay optional.
- *Two geometries.* The section must use the same constants as the 3D viewer. A test compares both header stacks.

## 10. Prior Art and Sources

The search was short (2026-12-25), so "not found" is no proof.

- **Section views in PCB tools:** Altium has a 3D section view with planes along the axes ([3D view](https://www.altium.com/documentation/altium-designer/pcb/3d-view)) and sections in drawings ([Board Section View](https://www.altium.com/documentation/altium-designer/draftsman-board-section-view?version=20)). For KiCad I found only a third-party bridge to Blender ([Kileidoscope](https://forum.kicad.info/t/kileidoscope-open-source-real-time-interactive-kicad-to-blender-bridge-flex-pcb-ims-pcb-support/71755?page=2)).
- **Unrolled section along a path:** known from medical imaging as curved planar reformation, which unrolls a vessel ([example patent](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/9019272)). I found no PCB tool that uses it for nets.
- **Unplated holes:** makers describe the same problem with covered pads ([through holes without plating](https://www.scribd.com/document/501266428/ThroughHoleNoPlating), [double-sided boards](https://www.instructables.com/Double-sided-PCBs-with-a-laser-cutter)).
- **Plating thickness:** 20 to 25 µm on average, depending on the class ([IPC-6012 overview](https://jlcpcb.com/blog/ipc-6012-standards), secondary source).
- **Learning:** Cohen (2011), *Visualizing Cross Sections: Training Spatial Thinking Using Interactive Animations*, Proc. Cognitive Science Society 33 ([abstract](https://escholarship.org/uc/item/419262cs)). The longer article by Cohen and Hegarty (2014, DOI 10.1016/j.lindif.2014.04.002) was not read for this concept.

## 11. Seen on the Way

Not part of this concept, not examined further:
- At 1440 × 900 in German, the view switch covers the buttons at the end of the command line in 2D and 2.5D.
- The routing assistant sometimes left 0.19 mm where the rule asks for 0.20 mm.
