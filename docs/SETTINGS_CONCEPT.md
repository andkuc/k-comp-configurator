# Settings Redesign — Concept (`#64`–`#68`)

Status: agreed with the maintainer on 2026-12-20; implemented ticket by ticket. Move this file to `docs/archive/` once `#68` is done.

## 1. Problems Today

1. **One long scroll page mixing four kinds of settings:** experience level (3 preset cards + 12 feature switches), personal display (UI/code text size), infrastructure (compile servers, Bearer tokens, `?compiler=` confirmation) and extensions (AI assistant slot), all with the same visual weight.
2. **Scattered preferences:** theme and language live only in the top bar, Auto-Save only in the Project menu, layout and Shield grid preferences have no visible home.
3. **The preset is a hidden behaviour switch.** Besides the 12 feature flags, five places read the preset label directly:
   - `src/ui/inspector/catalog-panel.ts` hides external duplicates of onboard modules only for `beginner`,
   - `src/workspaces/views/shield/index.ts` → `skill-capabilities.ts` maps `custom` to the **professional** Shield tool tier,
   - `src/ui/patterns/guide-modal.ts` recommends no pattern tier for `custom`,
   - `src/workspaces/views/device/device-flash-controls.ts` (ESP32 flash-offset presets) and `device-usbasp-controls.ts` treat `custom` like a non-Beginner.

   Flipping a single switch as a Beginner therefore silently unlocks all professional Shield tools, shows the catalog duplicates and drops the tier recommendation.
4. **Grouping does not follow the workspaces** (Shield and Program preview sit under "Device & Workspaces", Discrete Circuits under "Hardware"), and the `Advanced` / `Preview` tags repeat what the presets already say.
5. **"Reset" is ambiguous:** it resets preset and text sizes but keeps compile servers, without saying so.

## 2. Decisions

| Topic | Decision |
| :--- | :--- |
| Default preset | Stays **Professional** (practical during development). |
| Changing the level | Students may change it freely; no teacher lock. `?level=` keeps working as a start link. |
| Theme & language | Shown in Settings **and** kept as quick toggles in the top bar. |
| Structure | Five sections with a left navigation (below). |

## 3. Target Structure

```text
┌ Settings ─────────────────────────────────────────────────────────────┐
│ ▸ Experience Level │ ( 🌱 Beginner ) ( 🔧 Intermediate ) ( 🚀 Professional ) │
│   Display          │ Based on: Intermediate · 2 changes  [↺ Restore]      │
│   Compile          │ ▾ Customize                                          │
│   Project          │   Hardware   Optional signal pins   ● ● ●   [on]     │
│   Extensions*      │              3.3V / 5V switch       ○ ○ ●   [ON]     │
│                    │   Code · Device · Shield · Preview …                 │
└───────────────────────────────────────────────────────────────────────┘
  * only when an extension registers a settings slot
```

1. **Experience Level:** the preset cards; feature switches collapse under *Customize*, grouped by workspace (Hardware, Code, Device, Shield, Preview). Three level dots (B / I / P) show from which preset a feature is on, replacing the `Advanced` / `Preview` tags.
2. **Display:** theme, language, interface text size, code & monitor text size.
3. **Compile:** serverless option and server list with *Test*; the add form opens behind *+ Add server*; `?compiler=` confirmation stays at the top.
4. **Project:** Auto-Save, reset panel layout, clear local data.
5. **Extensions:** the existing `settings:renderExtensions` slot, hidden when empty.

Each section owns its own reset action, so it is always clear what gets reset.

## 4. Data Model: Base Preset + Overrides

`UserSettingsState` gains `basePreset: NamedSkillPreset`. The feature map stays the single source of truth for the 12 flags; `preset` becomes derived:

- `preset === basePreset` when the features equal `SKILL_PRESETS[basePreset]`, otherwise `'custom'`.
- Changing a feature never changes `basePreset`; choosing a preset card sets both.
- `getOverrides()` lists the feature keys that differ from the base preset; `restoreBasePreset()` re-applies it.
- **Every behaviour beyond the 12 flags reads `getBasePreset()`** (catalog duplicates, Shield tool tier, pattern tier recommendation, Device flash/USBasp hints), so a Beginner with one extra switch stays a Beginner. `getPreset()` remains only for the label (`Custom` badge).
- Reaching another preset's exact flags by toggling keeps the chosen base level; only a preset card changes it.
- Migration of `kcomp_settings_v1`: a stored `basePreset` wins; otherwise a stored named `preset` is the base; a legacy `custom` entry takes the preset with the fewest differing flags (ties go to the higher level, matching the old effective behaviour). The storage key does not change.

## 5. Delivery

| Ticket | Scope |
| :--- | :--- |
| `#64` | Store: `basePreset` + overrides, migration, hidden behaviours follow the base preset (bug fix, no layout change). |
| `#65` | Modal shell: left navigation (Experience Level, Display, Compile, Extensions), existing content moved unchanged, code split into `src/ui/modals/settings/`, deep links via `modal:openSettings { section }`. *Project* joins the navigation with `#68`, when it has content. |
| `#66` | Experience Level: *Customize* collapsible, workspace grouping, level dots, "Based on … · n changes · Restore". |
| `#67` | Display: theme and language in Settings next to the text sizes (top-bar toggles stay). |
| `#68` | Compile & Project: add-server form behind a button, new *Project* section (Auto-Save / reset layout / clear local data), per-section reset actions. |
