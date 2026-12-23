# Click-to-Place for Modules & Discrete Parts — Concept (`#69`–`#72`)

Status: **decisions agreed with the maintainer on 2026-12-20** (§10); `#69` (headless planning), `#70` (modules, desktop), `#71` (discrete parts with repeat mode) and `#72` (touch, keyboard & mobile) done 2026-12-20 — the batch is complete; §8 stays for later.

## 1. Today

| Step | Modules (catalog) | Discrete parts (circuit palette) |
| :--- | :--- | :--- |
| Trigger | Click on a catalog item, `Enter` in the catalog search, **Add** in the component info modal | Click on a palette item |
| What happens | `addComponent()` (`src/core/hardware/mutations.ts`) allocates header, I²C address, power pins and signal pins, pushes the instance with `customPos: null` and flashes / pans to it | `addDiscretePart()` (`src/core/circuit/circuit-ops.ts`) without `workbenchPos` |
| Position | Auto-docked into a left or right column (`computePlacedBoxes()`, I²C prefers the right side); **every auto-docked card re-flows** when the count changes | Fixed 2-column grid at `x = 960` (`getCircuitPartWorkbenchPos()`) |
| Settings | Afterwards in the inspector card: 3.3 V / 5 V rail (`powerRailSwitch`), I²C address (`i2cAddressSwitch`), optional pins (`optionalPins`); pin reassignment in the wiring panel | Afterwards in the circuit inspector: value (E24 etc.) and package |
| Problems | A missing free pin is only reported by a toast | — |

Resulting problems:

1. **No spatial control:** the new card lands somewhere and has to be dragged afterwards; adding a module can move other cards (re-flow).
2. **Consequences are invisible until it is too late:** which board pins will be used, which I²C header, whether the address collides.
3. **Configuration is a separate step in a different panel**, far away from the card on the canvas.

## 2. Goals & Non-Goals

**Goals**

- The new component **follows the pointer as a ghost** until it is placed with a click.
- **See before committing:** the ghost shows preview wires to the board pins that will be used, so pin choice and bus usage stay transparent (pedagogical core: no black-box magic).
- **Settings stay in the inspector:** right after placing, the new card is focused and highlighted there (and flagged when a pin could not be assigned).
- **One undo step** per placement; cancelling leaves no trace.
- Works with **mouse, touch and keyboard**; respects the experience level (Beginner sees the fewest choices).
- Headless, unit-testable planning in `src/core/`; no new dependencies; no project schema change (`customPos`, `rotation`, `workbenchPos` are already persisted).

**Non-Goals (this batch)**

- Choosing pins depending on the drop position (see §8).
- Placement in the Shield / Breadboard workspaces.
- Pushing overlapping cards aside automatically.
- A setup popover on the canvas (decision 1, §10).

## 3. Interaction Flow

```text
           click catalog item                click on canvas
  idle ───────────────────────▶ positioning ─────────────────▶ placed (inspector card focused) ──▶ idle
   ▲                               │  Esc / ✕
   └───────────────────────────────┘  (nothing changed)
```

### 3.1 Positioning (ghost follows the pointer)

- **Start:** click on a catalog item (also `Enter` in the search and **Add** in the info modal). The existing checks run *before* the session starts: maximum per design reached, wireless slot unsupported → toast as today, no ghost. Modules without a card (onboard wireless slot) are added immediately as today.
- **Ghost:** the real card rendering at reduced opacity with a dashed outline, grabbed at its centre, plus **dashed preview wires** to the planned board pins in their real wire colours. (Inkscape-safe: opacity and dash only, no `<filter>`.)
- **Suggested slot:** a dashed outline shows the auto-dock slot the module would get today. Within a snap radius (about 40 SVG units) the ghost snaps into it and is committed with `customPos: null`, so it stays auto-docked and the tidy two-column layout keeps working. Anywhere else it becomes a free position (`customPos`), using the existing 12-unit grid snap (`Alt` disables it, as when dragging).
- **Invalid zone:** over the board outline (`getBoardGeometry()`) the ghost turns red with the hint "not on the board"; a click there does nothing. Overlapping other cards is allowed (it is possible today as well) but shown with an amber outline.
- **While positioning:** `R` or a right-click rotates by 90° (`Shift`: back; changed 2026-12-20, the right-click used to cancel); wheel zoom and canvas panning keep working (a drag of more than 4 px pans, only a click without movement places — the same threshold as today).
- **Leaving the canvas:** the ghost is hidden, the session stays open. Clicking another catalog item switches the ghost; clicking the same item again cancels.
- **Cancel:** `Esc` or ✕ in the hint bar. Nothing is changed and no undo entry is created.
- **Hint bar** (floating at the bottom of the canvas, `aria-live`): "Click to place · R rotate · Esc cancel" with a ✕ button (plus ✓ on touch, §5).

### 3.2 After Placing — Settings in the Inspector

Settings are **not** chosen on the canvas (decision 1). After the click:

- the instance is committed with its position and planned pins, and **one** history snapshot is taken (like a card drag today);
- the new card becomes the focused one (`focusedId`), the inspector scrolls it into view and flashes it, so header, I²C address, rail and pins are one glance away;
- if a required pin could not be assigned, the card is flagged with `needs-action` (as today) and the toast names the pins;
- on mobile the view stays on the board; the toast offers a jump to the inspector.

## 4. Discrete Parts

The same session with a second target adapter:

- Ghost: the frameless part graphic (`renderFramelessCircuitPartSvg()`), no preview wires (a new part is unconnected).
- Commit: `addDiscretePart(doc, defId, { workbenchPos })`.
- The same invalid zone and rotation rules apply.
- **Start rotation (2026-12-20, maintainer):** one rule — pin 1 on top, pins read top to bottom (current flows downwards). New parts start at **90°**: two-pin parts stand upright (resistor, capacitors, inductor, LED, diode, buzzer, push button; anode / + on top), parts with legs at the bottom lie with the legs to the left (transistors C–B–E, MOSFET G–D–S, regulators IN–GND–OUT, potentiometer, slide switch, RGB LED, pin headers and screw terminals pin 1 first). **0°:** relay (coil left, contacts right), DIP ICs (pin rows top and bottom as in the datasheet), test point. The same for `Shift`+click; the table is exhaustive over the graphic kinds (`START_ROTATION` in `placement-host.ts`).

### 4.1 Repeat Mode — several parts in a row

Discrete parts are usually needed several times (resistors, LEDs, capacitors), so for them the session **stays open after each click** (modules stay single, decision 5):

```text
  click palette item ──▶ positioning ──click──▶ R1 placed ──▶ ghost R2 ──click──▶ R2 placed ──▶ ghost R3 …
                              ▲                                                                     │
                              └──── Esc / ✕ Done / same palette item again ◀──────────┘
```

- **Each click places one part** and a new ghost of the same type follows the pointer immediately. The ghost shows the next reference designator (`R2`, `R3`, …), so the student sees what is created next.
- **The next part copies the parameters of the last placed one** (e.g. 220 Ω): choose the value once in the circuit inspector (the ghost is hidden while the pointer is over the inspector, the session stays open), then keep placing.
- **Ending the mode uses the same gestures as cancelling** — they cancel only the ghost; parts already placed stay:
  - `Esc`,
  - **✕ Done** in the hint bar,
  - clicking the same palette item again (toggle; the palette item stays highlighted while the mode is on),
  - clicking another palette item switches to that part (the mode stays on), clicking a catalog module switches to single module placement.
- **Hint bar while repeating:** "Click places R3 · 2 placed · R rotate · Esc done" with **✕ Done**; `aria-live` announces each placed part.
- **Undo while repeating:** `Ctrl+Z` removes the last placed part and keeps the mode open (one undo step per part); redo works the same way.
- **When the mode ends**, the last placed part is selected in the circuit inspector (value, package) — the same rule as for modules.
- Events that cancel a session (board or workspace switch, project load, §7) end the repeat mode as well.

## 5. Touch, Keyboard & Mobile

- **Touch** (no hover): tapping a catalog item switches to the board view on mobile and shows the ghost at the suggested slot (or the centre of the visible area, moved beside the board if it would touch it). Dragging the ghost with one finger moves it, dragging elsewhere pans, pinch zooms; a tap never places. The hint bar shows **✓ Place** (disabled over the board), **↻** to turn the ghost (#95) and **✕ Cancel** (in repeat mode **✓ Place** keeps the mode open and **✕ Done** ends it).
- **Keyboard:** `Enter` on a catalog item or in the search shows the ghost at the suggested slot and moves focus to the hint bar, so the next `Enter` places; arrow keys move it by one grid step (`Shift` = 5 steps; the slot only snaps when the ghost is exactly on it), `R` rotates, `Enter` places (in repeat mode the next ghost appears at the next grid position — one footprint across the narrow side: a standing part beside it, away from the board, a lying part one row lower; the other way when that would touch the board), `Esc` cancels or ends the repeat mode and hands focus back to the catalog item. After placing a module, focus moves to the new inspector card; hint changes are announced via `aria-live`.
- **Mixed input:** a mouse move over the canvas, a finger or an arrow key switches the open session to that input (hint text and ✓ follow).
- **Quick add:** `Shift`+click on a catalog item keeps today's behaviour (immediate placement in the suggested slot) for power users and live demonstrations.

## 6. Architecture

1. **Headless planning in `src/core/` (no behaviour change, done in `#69`):** the allocation part of `addComponent()` lives in `src/core/hardware/instance-planner.ts`, which imports neither `core/state` nor the store (`[STATE-RATCHET]`, `[LAYER] core ↛ store`), so the design is passed in explicitly:
   - `planComponentInstance(state, compId, opts) → { draft, unassignedPins, relocations, blockedReason? }` — pure: no mutation of `state.active` / `state.nextInst`, no toasts, no bus events. `relocations` lists borrowed I²C header GND/VCC pins of other instances that the plan hands back to the power rail (computed on `pinMap` copies).
   - `applyPlannedInstance(state, planned, { customPos, rotation })` — plain data mutation (relocations, push, `nextInst`, `focusedId`); skips a relocation whose pin changed since planning.
   - `commitPlannedInstance(planned, { customPos, rotation, skipUndo })` in `mutations.ts` — one `history:push`, then apply. The add toasts, `workspace:recompute` and `target:flash` stay in `addComponent()` for now; `#70` can expose them for the session.
   - `addComponent()` becomes plan + commit, so presets, project loading, share links and quick add behave exactly as before. This also takes lines out of `mutations.ts` (474 lines, soft LOC warning).
   - The plan is computed when the session starts and recomputed at commit if the design changed in between.
2. **UI in a new folder `src/ui/workbench/placement/`:**
   - `session.ts` — the state machine (`idle → positioning → idle`), the single entry point for the catalog, search, info modal and shortcuts.
   - `targets.ts` — declarative `PlacementTarget` registry (`module`, `discrete`): ghost size, ghost rendering, preview wires, commit, post-placement focus. No `if/else` per kind in the session.
   - `target-discrete.ts` (`#71`) — the `discrete` adapter; the lazy circuit UI registers a host (`placement-host.ts` in `src/ui/circuit/`) that owns the circuit document. Repeat mode is the declarative `repeat` flag of a target; undo / redo are told apart by `design:replaced { reason: 'history' }`.
   - `ghost.ts` — renders into a dedicated `#placementLayer` above the components.
   - `hint-bar.ts` — the floating hint with ✕ / ✓ (and ↻ for touch).
3. **Card rendering:** `renderDockedComponentsAndWires()` in `src/ui/workbench/component-cards.ts` is one function of about 430 lines (file: 856 lines). A `renderComponentCard(box, opts)` has to be extracted first so the ghost uses the real card look without placing a draft into `state.active`.
   - Rejected alternative: a draft instance with an `isDraft` flag inside `state.active` would reuse all rendering, but codegen, persistence, share links, auto-save, rules, BOM and pin allocation would all have to skip drafts — too easy to leak.
4. **Pointer events:** an open placement session takes priority in the delegated `pointerdown` / `pointermove` / `pointerup` handlers of `src/ui/workbench/events.ts`.
5. **Guardrails:** the `core/state` import ceiling (98) must not grow — the placement modules receive data through the planner and existing modules or the app bus; feature gating via `settingsStore.getFeature()`, level-dependent defaults via `getBasePreset()`; new texts as `placement.*` keys through `node scripts/i18n-tool.mjs`.

## 7. Edge Cases

| Case | Behaviour |
| :--- | :--- |
| Board switch, workspace switch, project load while positioning | Session is cancelled first. |
| Undo / redo while positioning | Single placement (modules): session is cancelled first. Repeat mode (discrete parts): undo / redo the last placed part, the mode stays open (§4.1). |
| Window loses focus | Ghost hidden; session stays open until `Esc` / ✕. |
| Two pointers (pinch) while positioning | Pinch zoom as today; the ghost follows again afterwards. |
| No free pin for a required signal | The ghost shows the missing preview wire as a red stub; after placing, the inspector card is flagged `needs-action` and the toast names the pins. |
| Second module on the same I²C header / same address | Preview shows the shared bus; the alternative address is auto-selected as today and visible in the inspector card. |
| Auto-layout / reset positions afterwards | Work as today (free positions are reset, suggested-slot placements were never fixed). |
| Mobile view switch | Tapping a catalog item on mobile switches to the board view before the ghost appears. |

## 8. Later (not in this batch)

- **Position-aware pin allocation:** prefer board pins on the side or header nearest to the drop point and update the preview wires while moving. Strong pedagogically (short wires, mirrors real wiring), but it changes how pins are chosen and needs its own decision.
- Starting the same session by dragging directly from the catalog (pointer-down + move) instead of clicking.
- Pushing overlapping cards aside automatically.

## 9. Delivery (proposed tickets)

| Ticket | Scope | Depends on |
| :--- | :--- | :--- |
| `#69` | Core: split `addComponent()` into plan + commit (`instance-planner.ts`), no behaviour change; tests prove that planning does not mutate state and that `addComponent()` results are unchanged. | — |
| `#70` | Placement session for modules (desktop): ghost incl. extracted `renderComponentCard()`, preview wires, suggested-slot snap, invalid zone, `R`, `Esc`, hint bar, `Shift`+click quick add. | `#69` |
| `#71` | Discrete parts adapter (ghost, commit with `workbenchPos`) with **repeat mode** (§4.1: next reference designator in the ghost, parameters copied from the last part, end via `Esc` / ✕ Done / same palette item, undo per part), selection in the circuit inspector when the mode ends. | `#70` |
| `#72` | Touch and keyboard placement, mobile view, accessibility. | `#70` |

Each ticket adds Vitest cases (session state machine, commit / cancel / undo semantics) plus a real-pointer check in headless Chrome, as for the Customize-switch fix.

## 10. Decisions (2026-12-20)

| # | Question | Decision |
| :--- | :--- | :--- |
| 1 | When are the settings chosen? | **Only in the inspector** as today; after placing, the new card is focused and highlighted there. No popover on the canvas. |
| 2 | Free position vs. auto-dock | **Both:** snapping into the suggested slot keeps auto-docking, elsewhere free (grid). |
| 3 | Keep immediate placement as a shortcut? | **Yes,** `Shift`+click on a catalog item. |
| 4 | Dropping onto the board / onto cards | **Board blocked** (red ghost, click ignored); overlapping cards allowed with an amber outline. |
| 5 | Stay in placement mode after placing? | **Modules: no** (one module per click). **Discrete parts: yes**, repeat mode (§4.1), ended via `Esc`, ✕ Done or the same palette item (right-click rotates instead since 2026-12-20). |
| 6 | Position-aware pin allocation | Later, separate decision (§8). |
