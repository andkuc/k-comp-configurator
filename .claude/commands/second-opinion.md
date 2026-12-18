---
description: Read-only architecture and edge-case second opinion before implementing a feature or plan
argument-hint: "<plan file path or short topic description>"
---

Provide a concise, **read-only** architectural second opinion on `$ARGUMENTS` for `k-comp-configurator` against `AGENTS.md` and `docs/ARCHITECTURE.md`. Do **not** edit any files.

## Instructions
1. Read only the directly relevant plan/code files (never read `src/catalog/packs/**`, `dist/**`, or full `src/i18n/*.ts`).
2. Challenge assumptions constructively — assume another engineer/agent drafted this plan and wants blind spots surfaced before writing code.

## Output Format (Concise, 4 Sections)
1. **Hidden Risks & Edge Cases:** Hardware/board matrix (`kcomp-v2`, `esp32-s3-devkit`, `tinyarcbuddy`), serverless vs. compile-server mode, skill tiers (`Beginner`/`Intermediate`/`Professional`), Undo/Redo, persistence (`.kcomp.json` / `#cfg=`), or bundle/lazy-loading traps.
2. **Simpler Alternative:** If any proposed abstraction, file split, or state flow is heavier than needed, suggest a cleaner design.
3. **Guardrail & Test Checklist:** Which `AGENTS.md` invariants and deterministic test cases should be locked in from the start.
4. **Recommendation:** Clear `GO`, `GO WITH ADJUSTMENTS`, or `RETHINK` with top 1–3 concrete tweaks.
