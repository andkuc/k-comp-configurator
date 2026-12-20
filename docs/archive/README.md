# Archived Design Documents

Plans and concepts that have been implemented. They explain *why* the code looks the way it does, but they are no longer kept current: where they differ from [`../ARCHITECTURE.md`](../ARCHITECTURE.md) or the code, those win.

| Document | Implemented in |
| :--- | :--- |
| [`ARCHITECTURE_TARGET.md`](./ARCHITECTURE_TARGET.md) | SSOT consolidation `#44`–`#48`: `board-v1` packages, modular `catalog/modules/`, driver-pack `codeTemplates`, unified sync, TinyArcBuddy litmus test |
| [`SETTINGS_CONCEPT.md`](./SETTINGS_CONCEPT.md) | Settings redesign `#64`–`#68`: base preset + overrides, section navigation (`src/ui/modals/settings/`), Experience Level *Customize* with level dots, Display (theme & language), Compile & Project sections with per-section resets |
| [`SHIELD_EDITOR_ARCHITECTURE.md`](./SHIELD_EDITOR_ARCHITECTURE.md) | `v0.5.0` 2-layer plug-in Shield PCB editor (`#51`); the decisions that still hold are summarized in `ARCHITECTURE.md` §3.D |

Closed backlog tickets live in [`../BACKLOG_DONE.md`](../BACKLOG_DONE.md). Move a document here (and add a row) once the work it plans is done; fix its relative links when moving it.
