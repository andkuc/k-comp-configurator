---
description: Read-only adversarial review of the current Git diff against AGENTS.md
argument-hint: "[base-ref, e.g. main]"
---

Perform a **read-only** senior engineering review of the current change set in `k-comp-configurator`. Do **not** edit any files during this review.

## Scope
- If `$ARGUMENTS` is provided, inspect `git diff $ARGUMENTS...HEAD` (and `git log --oneline $ARGUMENTS..HEAD`).
- If `$ARGUMENTS` is empty, inspect `git status --short`, `git diff` (unstaged), and `git diff --cached` (staged). If working tree is clean, inspect `git show --stat HEAD` and `git diff HEAD~1..HEAD`.
- Read only the specific surrounding code lines needed to verify behavior; never read `src/catalog/packs/**`, `dist/**`, or full `src/i18n/*.ts` files.

## Review Checklist (High-Signal Only)
1. **Correctness & Edge Cases:** Logic bugs, off-by-one/unit errors (`mm` vs `um`/`mil`), Undo/Redo or store desync, null/undefined handling, race conditions, multi-board compatibility (`kcomp-v2`, `esp32-s3-devkit`, `tinyarcbuddy`).
2. **Architecture & Guardrails (`AGENTS.md`):**
   - Headless core (`src/types/`, `src/boards/`, `src/catalog/`, `src/store/`, `src/services/`, `src/core/`) stays 100% DOM-free.
   - No layer violations, no circular imports, no `window.KCOMP_*` globals, no unapproved `package.json` dependency changes, heavy modules stay lazy-loaded.
   - Strict TypeScript (`strict: true`), LOC budget (`<= 450` soft / `<= 550` hard for runtime files).
3. **Policy & Hygiene:**
   - SPDX headers on all new code/script files.
   - Zero school names anywhere; zero "Arduino" mentions in UI, sketches, or SVGs; zero `<filter>` in SVGs.
   - EN/DE/SQ i18n parity and sensible Dark/Light theme handling.
4. **Tests & Maintainability:**
   - Are real bug fixes covered by deterministic regression tests (Vitest / `node:test`)?
   - Any unnecessary complexity or dead code that can be simplified cleanly?
   - Does the change work around a weak spot (duplicated rule, special case, copied logic) that should be solved at its root?
5. **Definition of Done (`AGENTS.md` §5):** Go through the points marked *Review* and report each one the change misses. For a new entry in `scripts/baseline-exceptions.json` ask whether its reason holds.

## Output Format (Concise)
Group findings strictly by severity — skip empty sections and avoid cosmetic nitpicks:
- **Blocker** (must fix before merge)
- **Important** (real risk, edge case, or missing regression test)
- **Maintainability** (concrete simplification or LOC/boundary improvement)

For each finding state: `path:line` — concise issue — concrete fix.
End with a one-line verdict: `VERDICT: APPROVE | APPROVE WITH MINOR FIXES | CHANGES REQUESTED`.
