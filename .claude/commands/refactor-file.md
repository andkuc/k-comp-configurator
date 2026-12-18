---
description: Plan-first, behavior-preserving modularization/refactoring of a target file or subsystem
argument-hint: "<file-path or symbol>"
---

Refactor `$ARGUMENTS` in `k-comp-configurator` strictly following `AGENTS.md` (clean single-responsibility modules, `<= 450` soft / `<= 550` hard LOC, strict TypeScript, zero circular imports, DOM-free headless core).

## Step 1 — Plan First (No Edits Yet)
1. Inspect `$ARGUMENTS` and find its callers (excluding `src/catalog/packs/**`).
2. Present a concise refactoring plan:
   - **Target split:** exact file paths, single responsibility of each file, and projected LOC per file.
   - **Public contract:** preserved exports and typed interfaces (no behavior regressions).
   - **Boundary & DAG check:** confirm layer compliance (`scripts/check-boundaries.mjs`) and zero cycles.
   - **Verification plan:** which Vitest / `node:test` suites will verify parity.
3. **Stop and wait for explicit user approval** before creating or editing files.

## Step 2 — Execute After Approval
1. Add the required SPDX header to every newly created file:
   ```ts
   // SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
   // SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
   ```
2. Keep the diff strictly focused on the approved refactor (do not mix unrelated feature changes or dependency edits).
3. Run verification gates:
   - `npm run check:arch`
   - Relevant `npx vitest run ...` tests
   - `npm run build`
4. Summarize changed/added files with final LOC counts and verification results.
