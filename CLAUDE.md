# CLAUDE.md — Claude Code Guide for K-Comp Configurator

@AGENTS.md

---

## Claude Code Workflow Notes (Dual-Agent Collaboration)

1. **Single Source of Truth:** `AGENTS.md` defines all non-negotiable engineering rules, architecture boundaries, licensing/SPDX rules, and CLI tools. Keep all policy changes in `AGENTS.md` — do not duplicate rules here.
2. **Quota & Context Discipline:**
   - Never read `src/catalog/packs/**`, `dist/**`, `dist-rag/**`, `package-lock.json`, or full `src/i18n/{en,de,sq}.ts` files wholesale.
   - Always use the repo CLI helpers from `AGENTS.md` §4 (`npm run pack:inspect`, `node scripts/i18n-tool.mjs`, `npm run i18n:check`, `npm run l10n:stale`, `npm run boards:sync-server`).
   - Prefer scoped `git diff` and targeted file reads over broad codebase scans.
3. **Maker–Checker Handoff via Git:**
   - Never edit the same working tree simultaneously with another agent. Use feature branches (or a dedicated `git worktree`) and pass context through Git diffs and living docs (`docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, `docs/BACKLOG.md`).
   - Run automated gates before concluding code edits: `npm run check:arch`, `npm run i18n:check`, relevant `npx vitest run ...` suites, and `npm run build`.
4. **Reusable Project Commands (`.claude/commands/`):**
   - `/review-diff [base-ref]` — Read-only adversarial review of the current diff (default: working tree, or `<base-ref>...HEAD`).
   - `/refactor-file <path>` — Plan-first, behavior-preserving modularization (e.g. for `[LOC-SOFT]` files in 451–550 lines).
   - `/second-opinion <plan-or-topic>` — Read-only architecture & edge-case challenge before implementation.
