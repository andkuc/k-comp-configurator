# Section View Prototype

> **Status:** 2026-12-25 · belongs to [`SECTION_VIEW_CONCEPT.md`](../../SECTION_VIEW_CONCEPT.md) · not part of the app, the build or CI

A clickable prototype of the Shield section view: one cut line, two linked views, and a cut that follows the current. The UI text is German.

- **Open it:** open `index.html` in a browser. It is one self-contained file without a server, network access or libraries.
- **Data:** the `env_station` preset on K-Comp V2 with the compact Shield, a 330 Ω resistor and a green LED on D9, fully routed with the `fab-standard-2layer` rules. The geometry was exported from the running app at `a94ae27` (assembly bodies, pads, traces, vias, pour). For this project the app reports 0 errors and 0 collisions.
- **Computed live in the page:** sections, air gaps, current paths, resistances and voltages. Nothing is a stored picture.

## What to Try

1. *Passt es?* Drag the line A–A or press *Nächste Stelle*. The section starts at the lead of R1 inside capacitor C11.
2. Drag grip B down. The plan becomes a horizontal slice and stops at copper layers, lead tips and header plastic.
3. *Vergleich: heutige 2.5D-Ansicht* shows the same place as the app draws it today.
4. *Kommt der Strom an?* The line bends into the trace and the current runs from D9 back to GND. Then switch to *Selbst gefräst*.
5. *Erst raten* hides the section until you have tapped where you expect the tightest spot.

Every grip also works with the keyboard: arrow keys, Shift for larger steps, Page Up/Down for the next stop.

## Files

| File | Content |
| :--- | :--- |
| `index.html` | Styles, data (JSON, 1 unit = 0.01 mm), geometry engine and view, in this order. The engine ends at the line `// ── View ──` and never touches the DOM. |
| `tools/check-section.mjs` | Offline check with Node built-ins only. It compares the engine with independent point sampling, checks gaps and current paths, and prints the numbers quoted in the concept. |

```sh
node docs/mockups/section-view/tools/check-section.mjs   # ends with "All checks passed."
```

## Not Covered

- Live data: edits in the app do not reach the prototype.
- Other boards, free cut angles, solder mask, silkscreen, EN and SQ texts.
- The base-board copper. The app knows it only as a picture.

## When It Is Done

Delete this folder when the concept is implemented or dropped. The concept then moves to `docs/archive/`.
