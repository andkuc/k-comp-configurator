# Hardware UI Mockup (parked)

> **Status:** parked 2026-12-22 as `#121` in [`BACKLOG.md`](../../BACKLOG.md) · belongs to [`HARDWARE_UI_CONCEPT.md`](../../HARDWARE_UI_CONCEPT.md); resume notes in §13 there · not part of the app, the build or CI

A clickable mockup of the Hardware workspace concept. It covers the right panel (Modules · Board · Checks), the stage status chip, the alert pill and the canvas highlights.
- **Data:** the `env_station` preset on K-Comp V2, taken from `board.json`, `module.json` and the lab sheet as of 2026-12-22. The mockup computes nothing from the live app.
- **Language:** the UI text is German.
- **Toggles:** skill level, `H-D1` (a)/(b) and `H-D5` (a)/(a+), in the demo bar at the top.

## Files

| File | Content |
| :--- | :--- |
| `Main.dc.html` | The artboard: template, styles and logic (`class Component`, `renderVals()`) in the claude.ai Design canvas format. Same as the canvas file except for the SPDX comment in line 2. It still has the switch *Aufbau / Schaltplan & Messen*; that view is gone (`#276`). |
| `canvas.json` | The canvas index: one artboard (1440 × 900, fills the window, interactive) and the German "how to try it" note. |
| `tools/check-mockup.mjs` | Offline check, Node built-ins only: runs the logic with a stub, resolves every template hole, walks 65 click steps with 26 assertions. |
| `tools/render-static.mjs` | Renders 10 fixed states to static HTML and PNG in a local Chrome or Edge (`scripts/browser/`) and reports elements outside or clipped in the panel. |
| `tools/measure-tabs.mjs` | Natural width of the tab bars at 100 % and 130 % (the `H-D1` width check, concept §13.3). |

## Open It

- **Interactive:** the maintainer's copy is a private Design canvas in their claude.ai account.
  - To make a new one, ask Claude to create a Design canvas artifact from `Main.dc.html` and `canvas.json`, both served under `project/`.
  - If the canvas rejects the SPDX comment in line 2, remove it from the uploaded copy.
- **Without the canvas:** `Main.dc.html` does not open on its own, because it needs the canvas runtime (`support.js`). Render the fixed states instead:

  ```sh
  node docs/mockups/hardware-ui/tools/render-static.mjs
  ```

  The PNG and HTML files go to `mobile-audit-report/hardware-ui-mockup/` (git-ignored).
- **For a meeting or an offline record:** in the canvas, *Share › Export* saves PNG, PDF or HTML.

## Check After an Edit

```sh
node docs/mockups/hardware-ui/tools/check-mockup.mjs    # ends with "All holes resolved, no problems."
node docs/mockups/hardware-ui/tools/render-static.mjs   # no "outside" or "clipX" lines
node docs/mockups/hardware-ui/tools/measure-tabs.mjs    # tab widths at 100 % and 130 %
```

**Format rules the checks do not catch:**
- Keep the line `<script src="./support.js"></script>` in the head exactly as it is.
- Close every element and quote every attribute.
- Holes are dotted lookups only (`{{ d.rows }}`). Use `<sc-for list as>` for lists and `<sc-if value>` for conditions.
- Events are camelCase handlers that `renderVals()` returns.
- Icons are inline stroke SVG, never emoji.

## Not Covered

The mockup does not rebuild:
- dragging on the canvas, the catalog and the content of the Code tab;
- switching headers and the Escape chain;
- compact and medium layouts, ESP32-S3, TinyArcBuddy, Light Mode, EN and SQ texts.

## When It Is Done

Delete this folder when the concept is implemented (`HU-10` cleanup) or dropped. The concept itself then moves to `docs/archive/`.
