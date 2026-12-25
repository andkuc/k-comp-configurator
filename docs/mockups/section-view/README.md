# Section View Prototype

> **Status:** 2026-12-25, second version · belongs to [`SECTION_VIEW_CONCEPT.md`](../../SECTION_VIEW_CONCEPT.md) · not part of the app, the build or CI · the view itself is in the app since `#163`; the prototype stays as the record of the concept

A clickable prototype of the Shield section view: one cut line, two linked views, and everything the line does not hit in grey behind the cut. The UI text is German.

- **Open it:** open `index.html` in a browser. It is one self-contained file without a server, network access or libraries.
- **Data:** the `env_station` preset on K-Comp V2 with the compact Shield, a 330 Ω resistor and a green LED on D9, fully routed with the `fab-standard-2layer` rules. The geometry was exported from the running app at `a94ae27` (assembly bodies, pads, traces, vias, pour). For this project the app reports 0 errors and 0 collisions.
- **Computed live in the page:** sections, the grey side view and air gaps. Nothing is a stored picture.

## What to Try

1. Drag the line A–A. The section starts at the lead of R1 inside capacitor C11. The coloured cut moves, the grey picture stands still.
2. Drag the line past the edge of the Shield: the Shield stays visible in grey. Try the same under *Längs*.
3. Click a grey part, for example M3. The cut jumps into it.
4. Drag grip B down. The plan becomes a horizontal slice; what lies above it stays as a thin outline.
5. Turn the mouse wheel over the section or over the plan to leaf through the slices. This works only where the page itself does not scroll (window at least 900 px wide).

Every grip also works with the keyboard: arrow keys, Shift for larger steps, Page Up/Down for the next stop.

## Files

| File | Content |
| :--- | :--- |
| `index.html` | Styles, data (JSON, 1 unit = 0.01 mm), geometry engine and view, in this order. The engine ends at the line `// ── View ──` and never touches the DOM. |
| `tools/check-section.mjs` | Offline check with Node built-ins only. It compares the cut with independent point sampling and the grey side view with lines of sight, checks the air gaps, and prints the numbers quoted in the concept. |

```sh
node docs/mockups/section-view/tools/check-section.mjs   # ends with "All checks passed."
```

## Not Covered

- Live data: edits in the app do not reach the prototype.
- Other boards, free cut angles, zoom, solder mask, silkscreen, EN and SQ texts.
- The base-board copper. The app knows it only as a picture.

The first version also had a cut along the current and a guessing mode. The maintainer dropped both; they are only in the git history.

## When It Is Done

Delete this folder when the concept is implemented or dropped. The concept then moves to `docs/archive/`.
