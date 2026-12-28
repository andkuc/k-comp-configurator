# Mobile UI: Analysis, Concept & Implementation Plan

> **Status:** Draft 2026-12-22 · Phase 1 is a read-only analysis (no code changes) · snapshot `k-comp-configurator@4bceb50` · decisions `M-D1`–`M-D12` taken 2026-12-22 (§8.9)
> **Scope:** The global shell and all workspaces below the 1024 px desktop boundary, plus touch input on wider screens (tablets in landscape).
> **File references:** §§2–6 cite files and lines of that snapshot. `08-workspaces.css` no longer exists: #90 split it into `08-workspace-shell`, `09-device`, `10-settings`, `11-shield` and `12-circuit`.
> **Related:** [`PLACEMENT_CONCEPT.md`](./PLACEMENT_CONCEPT.md) §5 (#70–#72) · [`ENCLOSURE_3D_PRINT_CONCEPT.md`](./ENCLOSURE_3D_PRINT_CONCEPT.md) (#80) · [`BACKLOG.md`](./BACKLOG.md) #54 (Paket C)

**Key finding:** The phone UI is an overlay for the Hardware workspace, switched at one hard 960 px threshold. On phones, Hardware works in its single-panel flow. There are two P0 traps:
- the Device workspace is a dead end;
- a desktop focus-mode state blanks the phone panels.

Beyond that:
- Device and Shield keep their desktop grids inside `overflow: hidden` stages, so controls get cut off.
- The Shield canvas has no touch model.
- Tablets in landscape get the mouse desktop, with 45 targets below 24 px.

The causes are structural:
- 13 ad-hoc breakpoints;
- thresholds duplicated between CSS and JS;
- viewport policy inside the headless core;
- no coarse-pointer layer;
- no mobile contract for workspaces.

## Contents

1. Method and scope
2. Inventory
3. Test-matrix results
4. Platform capabilities
5. Findings
6. Structural causes
7. What already works
8. Concept
9. Implementation plan
10. Proposed backlog rows
11. Real-device checklist
12. Sources

---

## 1. Method and Scope

- **Static analysis:**
  - every `@media` rule in `src/styles/*.css`;
  - every `innerWidth` check;
  - every hover, right-click and pointer handler;
  - the shell in `index.html` and `src/workspaces/`.
- **Runtime audit:** `npm run dev` with headless Chrome, driven over the Chrome DevTools Protocol by zero-dependency Node scripts (session scratch, not committed). Each scenario:
  - sets device metrics with `mobile: true`;
  - turns on touch emulation, so `(pointer: coarse)` and `(hover: none)` match;
  - seeds `localStorage` (presets, settings, layout prefs);
  - drives taps, drags and two-finger pinches through `Input.dispatchTouchEvent`.

  A metrics probe then records:
  - visible interactive elements;
  - targets below 24 and below 44 CSS px;
  - elements outside the viewport or clipped by an ancestor;
  - horizontal overflow;
  - truncated text.

  The audit produced about 80 screenshots.
- **Matrix:** 360×640, 390×844 and 412×915 (phone portrait) · 844×390 (phone landscape) · 768×1024 (tablet portrait) · 1024×768 (tablet landscape, touch) · 1024×768 (desktop, mouse) · 961 and 960 (the threshold). Since #92 the audit script uses 600×960 and 1023×768 (the edges of `medium`) instead of 960 and 961, plus 1440×900.
  - Views: Board, Parts, Wiring, Code, ⋯ menu, Device, Shield, Program, Settings and an info modal.
  - Also: EN/DE/SQ at 360 and 390, dark and light themes, and rotation 390×844 → 844×390 → back.
  - Gesture suite: pan, pinch, card drag, wire handle, pin tap, Shield canvas.
- **Extra scenes:**
  - schematic overlay, help popover, discrete palette, touch placement, API drawer, patterns guide, Shield 3D;
  - a simulated iOS capability set, with `navigator.serial`, `navigator.usb`, `navigator.hid` and `showSaveFilePicker` removed.
- **Limits:** The audit runs on Chrome's engine only. WebKit behaviour (focus zoom, virtual keyboard, safe areas, long-press callouts) comes from documentation and is marked *verify*. No board was flashed from a mobile device.

## 2. Inventory

### 2.1 Global shell

| Element | Desktop (≥ 961 px) | Phone layout (≤ 960 px) |
| :--- | :--- | :--- |
| Viewport | `width=device-width, initial-scale=1.0, viewport-fit=cover` ([`index.html:8`](../index.html#L8)). No web manifest, no service worker. | Same meta tag, plus `html, body { height: 100dvh; overflow: hidden }` ([`03-mobile.css:16-21`](../src/styles/03-mobile.css#L16-L21)). |
| Topbar | Brand (badge, title, board select, project name) · workspace tablist · undo/redo, preset, project menu, extension slot, language, theme | 48 px tall, title and separator hidden. Project menu, language and theme are flattened into the ⋯ popover `#topbarActions` ([`04-workbench-themes.css:266-301`](../src/styles/04-workbench-themes.css#L266-L301), [`:938-982`](../src/styles/04-workbench-themes.css#L938-L982)). **The workspace tablist is hidden** ([`08-workspaces.css:197-199`](../src/styles/08-workspaces.css#L197-L199)). |
| Navigation | Workspace tablist ([`shell.ts:137-177`](../src/workspaces/shell.ts#L137-L177)) | Static bottom nav `#mobileNav` with Board, Parts, Wiring and Code plus badges ([`index.html:303-339`](../index.html#L303-L339)). It drives `body[data-mobile-view]` ([`dom-utils.ts:49-70`](../src/ui/dom-utils.ts#L49-L70)). |
| Modals (settings, info, print, SVG, about) | `role=dialog aria-modal` | 90 dvh tall with internal scroll. The settings nav becomes horizontal. |
| Toasts | Bottom right | `bottom: calc(66px + env(safe-area-inset-bottom))` ([`03-mobile.css:454-458`](../src/styles/03-mobile.css#L454-L458)) |
| Board switcher | `#boardSelect` | Has its own `innerWidth <= 960` check ([`board-switcher.ts:83`](../src/ui/board-switcher.ts#L83)) and an 11.5 px font ([`07-multiboard-charter.css:75-77`](../src/styles/07-multiboard-charter.css#L75-L77)). |
| Theme / language | Topbar buttons | Inside the ⋯ popover |

### 2.2 Workspaces

| Workspace | Structure | Phone behaviour today |
| :--- | :--- | :--- |
| **Hardware** | Sidebar (catalog) · stage (SVG 1320×690 with warnings bar, pin legend, stage-mode switch, placement hint, resource HUD, zoom HUD, shortcuts popover, tooltip) · onboard strip · inspector (Wiring and Code tabs) | One panel per `data-mobile-view`. The canvas has `touch-action: none`; pan and pinch use Pointer Events ([`events.ts:24-96`](../src/ui/workbench/events.ts#L24-L96)). Touch placement from #72 works. |
| **Program** (preview, v0.6) | Placeholder with a roadmap tag and a back button | Scrolls, fine. |
| **Device** | `.dev-body-grid`. Monitor/plotter split `minmax(320px,1fr) minmax(360px,1.15fr)`. Flash, self-test, USBasp and MicroPython panels. | At ≤ 1020 px: one column with two fixed rows ([`08-workspaces.css:869-874`](../src/styles/08-workspaces.css#L869-L874)) inside an `overflow: hidden` stage ([`:217-221`](../src/styles/08-workspaces.css#L217-L221)). Buttons are gated by capability; Demo Stream works. |
| **Shield** (lazy) | Four columns `44px 218px minmax(320px,1fr) 244px` ([`08-workspaces.css:2829-2835`](../src/styles/08-workspaces.css#L2829-L2835)). 2D editor, 3D viewer, phases, coach, CLI. | Variants at ≤ 1080 and ≤ 860 px ([`:3162-3204`](../src/styles/08-workspaces.css#L3162-L3204)). The 2D canvas is mouse-only ([`interaction.ts`](../src/workspaces/views/shield/interaction.ts)). The 3D viewer uses OrbitControls, and touch works there. |
| **Enclosure** (#80) | Concept only | — |

### 2.3 Breakpoints and viewport logic

- **CSS:** 31 `@media` rules use 13 distinct widths (400, 560, 600, 640, 720, 860, 960, 1020, 1080, 1180, 1220, 1360, 1420), plus `min-width: 961px`. They are spread over five partials. **No** `pointer` or `hover` media query exists anywhere.
- **JS:**
  - `isMobileViewport()` returns `window.innerWidth <= 960` and lives in the headless core ([`state.ts:151-153`](../src/core/state.ts#L151-L153)). Five UI modules call it, and so does `core/hardware/mutations.ts`.
  - The same check is repeated in [`main.ts:225`](../src/main.ts#L225) and [`board-switcher.ts:83`](../src/ui/board-switcher.ts#L83).
  - The pin legend uses `<= 1280` instead ([`chrome-prefs.ts:111`](../src/ui/chrome-prefs.ts#L111), `:133`, `:149`).
  - The mobile view is stored in three places: `state.mobileView`, `uiSessionStore` and `body[data-mobile-view]`.
  - The core makes mobile UI decisions itself ([`mutations.ts:125-131`](../src/core/hardware/mutations.ts#L125-L131), [`persistence.ts:415-416`](../src/core/persistence.ts#L415-L416)).

## 3. Test-Matrix Results

| Viewport | Topbar · ⋯ menu | Hardware | Device | Shield | Program · Settings · Modals |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **360×640** | ✕ board select overlaps undo, project name overlaps preset, redo pushed out · ✕ SQ language and theme toggle off-screen | ⚠ With a preset loaded the canvas is 360×302 (warnings bar 76 px, onboard strip ≈ 157 px). The stage-mode switch overlaps the SRAM pill. 11 targets < 24 px. | ✕ Stage clipped by 136 px, plotter pane by 117 px | ✕ Grid 631–641 px wide, 24 controls unreachable. In DE/SQ the phase stepper overflows by up to 30 px. | ✓ Program scrolls · ✓ Settings (nav tab label truncated to "Com…") · ✓ info modal (API title truncated) |
| **390×844** | ✓ · ✓ | ✓ Canvas 390×506; 11 targets < 24 px. The help popover is clipped at the top. | ✕ Plotter pane clipped by 117 px | ✕ 631 px wide, 20 controls unreachable | ✓ |
| **412×915** | ✓ · ✓ | ✓ | ✕ Plotter pane clipped by 70 px | ✕ 19 controls unreachable | ✓ |
| **844×390** | ✓ · ✕ 8 items unreachable (Export diagram, SVG library, Settings, About, EN/DE/SQ, theme) | ⚠ Canvas 844×138 | ✕ Clipped by 289 px (Time/FFT, timebase, Auto-Y, PNG unreachable) | ✕ Clipped by 194 px (2D/3D/2.5D, CAD/Preview, zoom, CLI, status) | — |
| **768×1024** | ⚠ Phone layout stretched to 768 px, no workspace switcher | ✓ Canvas 768×772, one panel at a time | ✓ No clipping, but the dead end applies (MF-02) | ⚠ The ≤ 860 stack is usable, but there are no touch gestures | ✓ |
| **1024×768 touch** | ⚠ Identical to the mouse desktop: workspace tabs 24 px tall, undo/redo 28×23, project menu button 74×24 | ⚠ Canvas 428×519, because sidebar and inspector take 584 px. 45 targets < 24 px. | ✓ 9 targets < 24 px | ✓ Desktop grid, mouse-only canvas | ✓ |
| **1024×768 mouse** | ✓ (reference) | ✓ | ✓ | ✓ | ✓ |
| **961 / 960** | Hard switch between the full desktop and the phone layout | Canvas 365×441 at 961 vs 960×468 at 960 | ✕ Plotter clipped by 39 px at 961 | — | — |

Cross-cutting results:
- **Locales:** DE and SQ break only the Shield stepper. DE toasts wrap to three lines. The nav labels fit ("Bauteile", "Kabel").
- **Themes:** Nothing breaks in only one theme; light mode shows the same overlaps as dark.
- **Rotation:** 390×844 → 844×390 → back keeps the current view, but the board is not refitted (it stays letterboxed).
- **Gestures:**
  - Hardware: pan and pinch work on the empty canvas and on cards. Pinch fails when the first finger lands on a rewire handle.
  - Hardware hit areas at "Fit" on a 390 px phone: wire handles ≈ 9×9 px on screen, board pin hit areas ≈ 6.4×6.4 px. A tapped pin tooltip stays visible until the next tap.
  - Shield 2D: a one-finger drag does nothing, and a pinch zooms the whole page (`visualViewport.scale` goes from 1 to 5).
  - Shield 3D: orbit and zoom work.
- **Simulated iOS capabilities:** Connect and Flash are disabled, Demo Stream works, and no exceptions occur. The banner says "Web Serial requires a Chromium browser (Edge / Chrome / Brave)", which is wrong on iOS (MF-23).
- **Extra scenes:**
  - Touch placement works (#72).
  - The schematic overlay renders, but the warnings bar eats canvas height.
  - The API drawer is fine.
  - The patterns guide shows raw i18n keys (S-1).

## 4. Platform Capabilities

| Capability (used for) | Chrome Android | Safari iOS / iPadOS (= every iOS browser) | Firefox Android | Degradation today | Recommendation |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Web Serial** (monitor, plotter, STK500/esptool flashing, MicroPython REPL) | ✓ since **148** (stable 2026-05-05) for USB and Bluetooth serial devices; 138–147 Bluetooth RFCOMM only. Google calls the device set "limited" [1][2][3]. `setSignals` (DTR/RTS reset) since 138 [4]. | ✕ WebKit declined it [5] | ✕ [3] | Buttons disabled, Demo Stream, copy written for desktop only | Gate by capability. On Android mark it "experimental" until it is verified per board (M-D9). On iOS explain the limit and offer Demo Stream. |
| **WebUSB** (USBasp) | ✓ since 61, over USB OTG [6] | ✕ [5][6] | ✕ | Buttons disabled | Gate by capability; verify on real Android devices |
| **WebHID** (MCP2221 reset on K-Comp V2) | ✕ [7] | ✕ | ✕ | The reset chain falls back to `cdc-dtr`, then manual | Keep the fallback and say so in the flash dialog |
| **File System Access** `showSaveFilePicker` (save `.kcomp.json`) | Since 132 [8][9]. Early reports say save-as cannot create new files. *verify* | ✕ | ✕ | Download fallback on non-abort errors ([`project-actions.ts:44-68`](../src/ui/project-actions.ts#L44-L68)) | Keep the fallback; offer "Download instead" after a cancel (MF-27) |
| **Compression/DecompressionStream** `deflate-raw` (share links, ZIP export) | 103+ [10] | 16.4+ [10] | 113+ [10] | Compression falls back. Decompression throws, and the share link is silently ignored (MF-28). | Tell the user why a link could not be opened |
| **WebGL2** (Shield and Enclosure 3D) | ✓ | 15+ [11][12] | ✓ | three.js is lazy-loaded | Keep. Fall back to 2D on context loss. |
| **Workers + WASM** (Enclosure kernel, #80) | ✓ | ✓ | ✓ | — | Single-threaded only. WASM threads need `SharedArrayBuffer`, which requires COOP/COEP cross-origin isolation [13][14], and GitHub Pages cannot set those headers. |
| **Web Share** (not used yet) | ✓ | 12.2+ [15][16] | *verify* | Clipboard copy | Use it for share links and files when present |
| **Screen Wake Lock** (not used yet) | 84+ [17] | 18.4+ (16.4–18.3 partial, not in Home Screen apps) [17] | 126+ [17] | — | Hold the lock while flashing or monitoring |
| **`interactive-widget`** viewport key | 108+ [18][19] | ✕ (WebKit bug 259770) [20] | ✓ [19] | — | Handle `visualViewport` first (works in both engines), decide later (M-D10) [23] |

Notes:
- On iOS every browser is a WebKit shell. Apple allows other engines in the EU, but no major browser ships one yet [21][22]. For capability purposes, "iOS" means "WebKit".
- In-app browsers support neither Web Serial nor WebUSB [3][6]. This matters for share links opened from messengers on Android, which run in a WebView. Those users need an "Open in Chrome" hint.

## 5. Findings

**Type:**
- `broken`: an existing behaviour is defective (*defekt*).
- `missing`: a capability is absent (*fehlt*).
- `outdated`: it used to fit but no longer does (*veraltet*).

**Severity:**
- `P0`: no in-app way to complete or leave a core task.
- `P1`: a core task is degraded, or controls are unreachable on a target device class.
- `P2`: polish, consistency, accessibility beyond the minimum, or a risk to check on real devices.

*verify* means the finding comes from docs or emulation and needs a real-device check.

| ID | Area | Viewport | Observation | Cause | Type | Sev |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| MF-01 | Shell / navigation | ≤ 960 | No workspace switcher. The topbar tablist is `display: none`, and the bottom nav only switches Hardware panels. Device, Shield and Program can only be reached through incidental entry points, such as the Code tab's "→ Device" button or a `?ws=` URL. | [`08-workspaces.css:197-199`](../src/styles/08-workspaces.css#L197-L199), [`index.html:303-339`](../index.html#L303-L339) | missing | P1 |
| MF-02 | Device | ≤ 960 | **Dead end:** in Device the bottom nav stays visible but only changes `data-mobile-view`. The workspace stays `device` and `#workspace` stays hidden (verified at 390×844). Device has no back button. Only a reload gets you out, because `activeWorkspace` is not persisted, and the reload ends the serial session. | [`dom-utils.ts:49-70`](../src/ui/dom-utils.ts#L49-L70), [`app-events.ts:408-431`](../src/ui/app-events.ts#L408-L431), [`shell.ts:195-221`](../src/workspaces/shell.ts#L195-L221); entry point [`app-events.ts:378-380`](../src/ui/app-events.ts#L378-L380) | broken | **P0** |
| MF-03 | Hardware panels | ≤ 960 (rotated tablets, narrow windows) | **Focus-mode leak:** a collapse state saved on a wider viewport (`kcomp_layout_v2` keys `sc`/`ic`) hides `.sidebar` and `.inspector` in the phone layout. Parts, Wiring and Code render empty. The collapse buttons are hidden at ≤ 960, so the only way out is Settings › Project › Reset layout. Verified with `{sc: true, ic: true}` at 390×844. | [`06-usability-info.css:18-23`](../src/styles/06-usability-info.css#L18-L23) (specificity 0,3,0) overrides [`03-mobile.css:140-155`](../src/styles/03-mobile.css#L140-L155) (0,2,1). Buttons hidden by [`06-usability-info.css:364-368`](../src/styles/06-usability-info.css#L364-L368); state applied by [`chrome-prefs.ts:62-76`](../src/ui/chrome-prefs.ts#L62-L76). | broken | **P0** |
| MF-04 | Topbar | 360 | The board select overlaps undo, the project name overlaps the preset select, and redo is pushed out of view. | [`03-mobile.css:65-72`](../src/styles/03-mobile.css#L65-L72), [`04-workbench-themes.css:42-63`](../src/styles/04-workbench-themes.css#L42-L63), [`07-multiboard-charter.css:75-77`](../src/styles/07-multiboard-charter.css#L75-L77) | broken | P1 |
| MF-05 | ⋯ menu | 360×640, 844×390 | The absolutely positioned popover has no `max-height` and does not scroll. At 360×640 the SQ language button and the theme toggle are off-screen; at 844×390 eight items are unreachable. | [`03-mobile.css:87-112`](../src/styles/03-mobile.css#L87-L112), [`04-workbench-themes.css:266-301`](../src/styles/04-workbench-themes.css#L266-L301), [`:938-982`](../src/styles/04-workbench-themes.css#L938-L982) | broken | P1 |
| MF-06 | Device | phones, 961–1020 | Two fixed rows inside an `overflow: hidden` stage clip the plotter pane: by 117 px at 360 and 390, 70 px at 412, and 289 px at 844×390, where Time/FFT, timebase, Auto-Y and PNG become unreachable. Even the desktop layout at 961 loses 39 px. | [`08-workspaces.css:217-221`](../src/styles/08-workspaces.css#L217-L221), [`:869-874`](../src/styles/08-workspaces.css#L869-L874) | broken | P1 |
| MF-07 | Shield | ≤ 860 | **Grid blowout:** `.shield-rail-slot` keeps `min-width: auto` inside a `1fr` track, so the body grows to 631–641 px. The stage has `overflow: hidden`, so 19–24 controls are unreachable on phones. At 844×390, 194 px are also clipped vertically. | [`08-workspaces.css:3187-3204`](../src/styles/08-workspaces.css#L3187-L3204), [`:2842-2845`](../src/styles/08-workspaces.css#L2842-L2845), [`:2779-2784`](../src/styles/08-workspaces.css#L2779-L2784) | broken | P1 |
| MF-08 | Shield 2D canvas | all touch | **No touch model:** pan needs the middle or right mouse button or Shift, and zoom needs a wheel. `.shield-canvas` has `touch-action: auto`, so a one-finger drag does nothing and a pinch zooms the whole page (`visualViewport.scale` 1 → 5). | [`interaction.ts`](../src/workspaces/views/shield/interaction.ts) (mouse-only handlers); no `touch-action` rule | missing | P1 |
| MF-09 | Hardware canvas | all touch | Pinch fails when the first finger lands on a rewire handle: the wire drag starts and the second pointer is ignored. Hit areas are defined in SVG user units (handle radius 15/9, segment stroke 15/11), so they shrink as you zoom out. At "Fit" on a 390 px phone, a handle is ≈ 9×9 px on screen and a pin hit area ≈ 6.4×6.4 px. | [`events.ts:193`](../src/ui/workbench/events.ts#L193), [`wire-svg.ts:151`](../src/ui/workbench/wires/wire-svg.ts#L151), [`:202`](../src/ui/workbench/wires/wire-svg.ts#L202), [`:230-238`](../src/ui/workbench/wires/wire-svg.ts#L230-L238) | broken | P1 |
| MF-10 | Hardware stage | phones, esp. 360×640 and landscape | Stacked chrome squeezes the canvas. With a preset it is 302 px tall at 360×640 and 138 px at 844×390, because the warnings bar takes 76 px and the onboard strip ≈ 157 px. The stage-mode switch overlaps the SRAM pill, and toasts cover the bottom of the canvas. | [`03-mobile.css:209-229`](../src/styles/03-mobile.css#L209-L229), [`:454-458`](../src/styles/03-mobile.css#L454-L458), [`01-base-layout.css:186-190`](../src/styles/01-base-layout.css#L186-L190) | outdated | P1 |
| MF-11 | Hover-only information | all touch | About 40 `mouseenter`/`mousemove`/`mouseleave` handlers carry information: pin tooltips, wire highlights, card chrome, catalog previews, code ↔ hardware highlighting. Touch fires them as a single emulated hover, so a tapped pin tooltip stays visible (still shown after 2.8 s). | e.g. [`board-layer.ts:48-50`](../src/ui/workbench/board-layer.ts#L48-L50), [`wire-svg.ts:246-266`](../src/ui/workbench/wires/wire-svg.ts#L246-L266), [`card-chrome.ts:213-224`](../src/ui/workbench/card-chrome.ts#L213-L224), [`catalog-panel.ts:294-319`](../src/ui/inspector/catalog-panel.ts#L294-L319), [`app-events.ts:221-225`](../src/ui/app-events.ts#L221-L225) | missing | P2 |
| MF-12 | Tap targets | phones; 1024×768 touch | Many targets are below WCAG 2.2 SC 2.5.8 (24×24 px) [24]. Each phone view has 10–13 of them: info pill 15×15, pin legend toggle 51×17, rail and address switches 18 px tall, optional-pin chips 20 px, code-jump 20 px, group-mode 22 px, catalog locate 22×22, toast "Undo" 52×22. The Board view at 1024×768 has 45. | No shared tap token; sizes are set per component in `03`–`08` | missing | P1 (tablet) / P2 (phone) |
| MF-13 | Form controls | iOS (*verify*) | Safari zooms the page when a control below 16 px gets focus. Affected: board select (11.5 px), preset select (14.5 px), Device baud, filter, send, line-ending and timebase controls (11.5–13.5 px), Shield selects, number inputs and CLI (11.5 px). Catalog search already uses 16 px. | [`07-multiboard-charter.css:75-77`](../src/styles/07-multiboard-charter.css#L75-L77); Device and Shield control rules in `08-workspaces.css` | broken | P1 |
| MF-14 | Tablet portrait / threshold | 768×1024; 961/960 | Tablets in portrait get the phone single-panel layout, stretched to 768 px. The layout flips completely at 960/961, and at 961 the canvas is only 365 px wide, narrower than on a 390 px phone. | The single `max-width: 960px` scope in `03-mobile.css` and the ≤ 960 blocks in `04`–`08` | outdated | P2 |
| MF-15 | Touch on wide screens | 1024×768 touch, touch laptops | No `(pointer: coarse)` or `(hover: none)` rules exist, so touch tablets in landscape get the mouse desktop. The audit results are identical to the mouse run: resizers, hover affordances, 20–24 px controls, right-click actions and a 428×519 canvas. | All of `src/styles/*.css` (no such rules) | missing | P1 |
| MF-16 | Breakpoints | — | 13 distinct widths plus `min-width: 961px` across 31 `@media` rules. JS repeats 960 three times and uses 1280 for the pin legend. There is no single source. | `src/styles/*.css`; [`state.ts:151-153`](../src/core/state.ts#L151-L153), [`main.ts:225`](../src/main.ts#L225), [`board-switcher.ts:83`](../src/ui/board-switcher.ts#L83), [`chrome-prefs.ts:111`](../src/ui/chrome-prefs.ts#L111) | outdated | P2 |
| MF-17 | Architecture | — | Viewport policy lives in the headless core: `core/state.ts` reads `window.innerWidth`, `core/hardware/mutations.ts` decides `needsMobileFit`, and `core/persistence.ts` emits `ui:setMobileView`. The mobile view is stored three times (`state.mobileView`, `uiSessionStore`, body attribute). | [`state.ts:77-78`](../src/core/state.ts#L77-L78), [`:151-153`](../src/core/state.ts#L151-L153), [`mutations.ts:125-131`](../src/core/hardware/mutations.ts#L125-L131), [`persistence.ts:415-416`](../src/core/persistence.ts#L415-L416), [`dom-utils.ts:49-70`](../src/ui/dom-utils.ts#L49-L70); `[HEADLESS+]` baseline in [`boundary-rules.mjs`](../scripts/boundary-rules.mjs) | outdated | P2 |
| MF-18 | Hardware canvas | resize/rotate across 960 | Wire hit radii are chosen once per render (`const mobile = isMobileViewport()`) and are not re-rendered when the viewport crosses 960, for example on rotation or in split screen. Rotation does not refit the board either. | [`wire-svg.ts:27`](../src/ui/workbench/wires/wire-svg.ts#L27), [`main.ts:225`](../src/main.ts#L225) | broken | P2 |
| MF-19 | Help / shortcuts popover | phones | Fixed width (296/260 px) and no `max-height`, so it is clipped at the top at 390×844. It lists keyboard shortcuts only, no touch gestures. | [`06-usability-info.css:124-131`](../src/styles/06-usability-info.css#L124-L131), [`:369-371`](../src/styles/06-usability-info.css#L369-L371) | outdated | P2 |
| MF-20 | Accessibility | ≤ 960 | The bottom nav buttons expose no state (`aria-current` or `aria-pressed`). The ⋯ menu only toggles `.open` and `aria-expanded`. With the switcher hidden, assistive technology has no route to the other workspaces either. | [`index.html:303-339`](../index.html#L303-L339), [`dom-utils.ts:53-55`](../src/ui/dom-utils.ts#L53-L55), [`app-events.ts:414-431`](../src/ui/app-events.ts#L414-L431) | missing | P2 |
| MF-21 | Safe areas | notch phones, landscape (*verify*) | `viewport-fit=cover` is set, but only the bottom nav and the toasts use `env(safe-area-inset-bottom)`. The topbar, the side insets in landscape and full-height sheets ignore top, left and right [23]. | [`index.html:8`](../index.html#L8), [`03-mobile.css:387-395`](../src/styles/03-mobile.css#L387-L395) | missing | P2 |
| MF-22 | Virtual keyboard | phones (*verify*) | There is no `visualViewport` handling. By default both engines resize only the visual viewport [18], while `html, body { height: 100dvh; overflow: hidden }` stays in force. Inputs near the bottom (serial send, Shield CLI) can end up under the keyboard, and the fixed bottom nav competes for the space that is left. | [`03-mobile.css:16-21`](../src/styles/03-mobile.css#L16-L21), [`index.html:8`](../index.html#L8) | missing | P2 |
| MF-23 | Degradation copy | iOS, Android | The gating itself is correct: buttons disabled, Demo Stream works, no exceptions. The copy is written for desktops only. "Requires a Chromium browser (Edge / Chrome / Brave)" is wrong on iOS, where Chrome is WebKit. The flash compatibility table has no Android row (Web Serial 148+, WebUSB yes, WebHID no). | [`device-flash-info-modal.ts:35-80`](../src/workspaces/views/device/device-flash-info-modal.ts#L35-L80), i18n `dev.flashInfoRow*`, [`device-transport.ts:284-286`](../src/services/device-transport.ts#L284-L286) | outdated | P2 |
| MF-24 | Hardware canvas | touch | A one-finger drag that starts on a module card moves the card; only the empty canvas pans. On a dense board at phone zoom, panning without accidentally moving cards is hard. | [`events.ts:226-236`](../src/ui/workbench/events.ts#L226-L236) | outdated | P2 |
| MF-25 | Touch parity of actions | touch | Some actions exist only as right-click or key actions: quick-rotate a module, rotate a discrete part (`R`), delete a schematic wire (Delete). The placement hint bar offers ✓/✕ but no rotate. Whether a long-press fires `contextmenu` depends on the engine (*verify* on iOS). | [`card-chrome.ts:63-69`](../src/ui/workbench/card-chrome.ts#L63-L69), [`canvas-layer.ts:229-234`](../src/ui/circuit/canvas-layer.ts#L229-L234), [`wire-renderer.ts:195-200`](../src/ui/circuit/wire-renderer.ts#L195-L200), [`circuit/index.ts:239-245`](../src/ui/circuit/index.ts#L239-L245), [`hint-bar.ts`](../src/ui/workbench/placement/hint-bar.ts) | missing | P1 (iOS) / P2 |
| MF-26 | Device plotter | touch (*verify*) | The measure drag uses pointer capture, but the plot surface declares no `touch-action`. A horizontal drag may therefore scroll or zoom the page instead of measuring. | [`plotter-controls.ts:211-256`](../src/workspaces/views/device/plotter/plotter-controls.ts#L211-L256) | missing | P2 |
| MF-27 | Save on Android | Chrome Android 132+ (*verify*) | `saveProjectFile()` prefers `showSaveFilePicker` when it exists. On Android the picker is new and reportedly cannot create new files. If the user then backs out, the `AbortError` returns silently: nothing is saved and no download is offered. Other errors already fall back to a download. | [`project-actions.ts:44-68`](../src/ui/project-actions.ts#L44-L68) | missing | P2 |
| MF-28 | Share links | all, esp. phones | A `#cfg=` link that cannot be decoded is ignored with a `console.warn` only. Causes include a link truncated by a messenger, or a missing `DecompressionStream` on iOS < 16.4. The user silently gets the autosave or an empty project. | [`persistence.ts:275-287`](../src/core/persistence.ts#L275-L287), [`document.ts:71-74`](../src/core/document.ts#L71-L74) | missing | P2 |

**Side findings (not mobile-specific, separate tickets):**

| ID | Area | Observation | Cause | Type | Sev |
| :--- | :--- | :--- | :--- | :--- | :--- |
| S-1 | Patterns guide | The filter chips show the raw keys `bguide.filterL1`–`L3`. The keys do not exist, and `i18n:check` cannot see template-literal keys. | [`guide-modal.ts:123`](../src/ui/patterns/guide-modal.ts#L123) | broken | P2 |
| S-2 | Program workspace | The placeholder shows "Target v0.5" (hard-coded), while the registry and the roadmap say v0.6. | [`program-view.ts:23`](../src/workspaces/views/program-view.ts#L23) | outdated | P2 |

## 6. Structural Causes

1. **One threshold, two layouts.** Everything ≤ 960 px is "phone", everything above is "desktop". There is no medium band (tablet portrait, phone landscape, split screen), no height class (landscape phones) and no input class (touch on wide screens). The later ad-hoc widths patch symptoms one component at a time.
2. **The same value is defined in several places.** CSS uses `max-width: 960px`, JS uses `innerWidth <= 960` three times and `<= 1280` once. The mobile view lives in `state`, in `uiSessionStore` and in a body attribute. Desktop collapse prefs leak into the phone layout. Values are read once at render time instead of being subscribed to.
3. **Viewport policy in the headless core.** `core/state.ts`, `core/hardware/mutations.ts` and `core/persistence.ts` know about phones. That makes them harder to test, and it keeps the `[HEADLESS+]` baselines alive.
4. **A mobile shell for Hardware only.** The bottom nav is static HTML for the four Hardware panels. Workspaces have no way to declare their small-screen layout. Device and Shield therefore inherit desktop grids inside `overflow: hidden` stages and lose controls instead of scrolling or reflowing.
5. **Scattered, order-dependent responsive CSS.** The mobile rules for one component live in up to five partials (`03`, `04`, `06`, `07`, `08`), and specificity and source order decide which rule wins (MF-03). CSS has no LOC budget; `08-workspaces.css` is 4,873 lines long.
6. **A mouse-first input model.**
   - Hover carries information; right-click and keys carry actions.
   - SVG hit areas are defined in user units.
   - Shield works only with wheel and middle button.

   Touch works only where it was added on purpose: Hardware pan/pinch and #72 placement.
7. **No guard rails.** No test exercises a mobile layout. jsdom cannot evaluate media queries or layout. Two existing tests assert CSS text by regex, which makes CSS refactors brittle.

## 7. What Already Works (Keep)

- The Hardware single-panel flow with nav badges, which is the pattern to generalise.
- Touch placement (#72): tap → ghost → ✓/✕ works on phones.
- Hardware canvas pan and pinch: Pointer Events, `touch-action: none`, iOS `gesture*` suppression, double-tap to fit.
- Catalog search at 16 px; the two-column catalog grid.
- Modals at 90 dvh; the responsive settings navigation.
- Touch orbit and zoom in the Shield 3D viewer.
- The Program placeholder scrolls.
- Device capability gating with Demo Stream; no exceptions without serial, USB or HID.
- Saving falls back to a download on non-abort errors; compression has a fallback.
- DE/SQ strings and both themes hold up, apart from one stepper.

---

## 8. Concept

### 8.1 Use cases and limits

| Device class | Primary use cases | Deliberately not targeted | Why |
| :--- | :--- | :--- | :--- |
| **Phone, portrait** (compact) | <ul><li>View and explain a project: board, pins, wiring list, code.</li><li>Small edits: add or remove a module, change a pin, rewire.</li><li>Shield PCB editing with precision aids (M-D4).</li><li>Open a teacher's share link; save and share.</li><li>Serial monitor and plotter, with Web Serial on Android and Demo Stream elsewhere.</li></ul> | <ul><li>Program editing (v0.6 editors)</li><li>Enclosure modelling</li><li>SVG library management</li><li>Lab-sheet print layout</li></ul> | Panel-heavy tools need width, and precise geometric work with fingers below 400 px needs precision aids (snap, nudge, zoom to selection). The main work still happens on lab PCs; the phone is a viewer, an editor for focused tasks and a companion next to the hardware. |
| **Phone, landscape** (`short`) | Board view with collapsed chrome; plotter | Panel-heavy tasks | Only 360–430 px of height |
| **Tablet, portrait** (medium) | Full Hardware editing in two panes; Device on Android; full Shield editing | — | Two panes fit; Shield uses the same precision aids as on phones |
| **Tablet, landscape** (expanded + coarse) | The desktop layout with touch sizing; full Shield | — | The layout fits; only the input differs |
| **iPhone / iPad** (WebKit) | Everything above except hardware access: Demo Stream, documentation, editing | Flashing and monitoring | The platform does not allow it [5] |

### 8.2 Layout system

**Size classes:**

| Class | Width | Typical devices | Shell |
| :--- | :--- | :--- | :--- |
| `compact` | < 600 px | phones in portrait | top app bar + bottom section nav, one section at a time, bottom sheets |
| `medium` | 600–1023 px | tablets in portrait, phones in landscape, split screen | top bar with workspace switcher, two panes where the workspace declares them, side sheets |
| `expanded` | ≥ 1024 px | tablets in landscape, laptops, desktops | today's desktop layout (unchanged for fine pointers) |

- **Modifiers:**
  - `short`: `(max-height: 500px)`, below 1024 px only (#92): a low desktop window keeps its layout.
  - `coarse`: `(pointer: coarse)`.
  - `hover-none`: `(hover: none)`. Not used for the canvases: since #95 the pointer type of each event decides there (§8.3).

  They combine freely with every size class; a 1024 px tablet is `expanded` + `coarse`.
- **Why 600 and 1024:**
  - 600 px separates portrait phones from everything else. It is also the compact/medium boundary of Android's window size classes.
  - 1024 px leaves today's desktop untouched: iPads in landscape and laptops stay `expanded`.
  - 600–1023 px gets a real medium layout instead of the stretched phone UI.
- **Single source of truth:**
  - `src/ui/layout/breakpoints.ts` holds DOM-free constants and media-query strings (`COMPACT_MAX_PX` 599, `MEDIUM_MAX_PX` 1023, `SHORT_MAX_HEIGHT_PX` 500).
  - `src/ui/layout/viewport.ts` is the only `matchMedia`-based service:
    - `getSizeClass()` names the class, `isMobileShell()` and `isSinglePanel()` answer the two questions callers have (is this the desktop layout, is the board covered by a panel);
    - `onSizeClassChange(cb)` and `onViewportChange(query, cb)` notify subscribers.

    All JS checks go through it. The state is not mirrored to attributes on `html` as first planned: no rule needed it.
  - CSS cannot read custom properties inside `@media` or `@container`. Native `@custom-media` is also unavailable without a build plugin, and a plugin would be a new dependency. So CSS keeps literal values, and a Vitest contract test parses `src/styles/**/*.css`. It fails on any width or height literal that is not defined in `breakpoints.ts`. The other widths sit on an allowlist per file that only shrinks: 19 entries before #92, 10 after it (five of them steps of the desktop topbar).
  - The core stays viewport-agnostic. The actions in `src/store/project/` emit domain events; the UI decides about toasts, fitting and mobile views. `mobileView` lives only in `uiSessionStore` (together with #54 C2).
- **Compact shell:**
  - **Top app bar:**
    - brand badge;
    - workspace button (icon + name ▾), which opens a workspace sheet;
    - undo/redo;
    - ⋯, which opens a sheet with project, board, preset, language, theme and settings.

    On `compact` the project name moves into the ⋯ menu and the brand badge is hidden (#91): at 400 px about 100 px are free, which the workspace button needs for itself. From 600 px on, the workspaces are icon tabs in the top bar (#92).
  - **Bottom nav:** shows the sections of the active workspace (at most five), rendered by the shell from the workspace's mobile spec. Badges stay.
  - **Sheets:** one dependency-free primitive, a bottom sheet on compact and a side sheet on medium. It serves the ⋯ menu, board and preset selection, help, long-press actions and compact inspectors. Each sheet:
    - has a `max-height` bound to `100dvh` minus safe areas and scrolls internally;
    - traps focus and closes on Escape or backdrop tap;
    - uses `aria-modal`.
  - **Stage chrome:** overlays get a priority order. On `compact`/`short`:
    - the warnings bar collapses to a counter chip;
    - the onboard strip becomes collapsible;
    - HUD pills wrap;
    - toasts stay clear of the canvas centre.

    Target with the demo preset: canvas ≥ 60 % of the viewport height at 360×640 and ≥ 55 % at 844×390.
- **Medium:** two panes where a workspace declares them, for example Hardware as canvas plus a side sheet for Parts and Inspector. The workspace switcher returns to the top bar.
- **Container queries:** some panels appear both as a narrow pane and as a full-width view. These get a named container and style their internals with `@container`. Result (#92): catalog, onboard strip, dialog cards and the stacked Shield parts list. The inspector cards fit from 300 to 575 px without a rule, and the Device panes only stack, which the window width decides. Containers exist below 1024 px only and never around `position: fixed` content or a page to print: containment would trap the first and disturb the breaks of the second. For the same reason the charter keeps its 720 px `@media` rule, which also matches a printed A4 page.

### 8.3 Input model

- **Pointer Events only.** One gesture helper, `src/ui/input/gestures.ts`, serves all canvases (Hardware, circuit, Shield 2D, plotter):
  - tap slop 8 px;
  - drag threshold 4 px for mouse, 8 px for touch and pen;
  - **pinch priority:** a second pointer always switches to pan/pinch and cancels a pending or running single-pointer drag, restoring its state;
  - long-press after 500 ms within 8 px slop;
  - double-tap to fit.

  `touch-action: none` applies to canvases only; panels keep native scrolling. The plotter is the exception with `pan-y` (#94): it has nothing to pan or pinch, measuring is horizontal, and with `none` a page that is longer than a phone could not be scrolled with a finger on the plot.
- **The pointer type of the event decides (#95),** not `(hover: none)`. A touch laptop and a phone with a mouse get both models at once:
  - *touch* gets the model below;
  - *pen* works like the mouse, with the 8 px threshold, and a long-press opens the action sheet;
  - *mouse* hovers, drags at once and right-clicks as before.
- **Replacing hover:** information must never be hover-only.
  - Tap-to-inspect: the first tap selects the element and pins the same info that a mouse gets as a tooltip. It never changes the design; the only exception is a DIP switch, which toggles at once.
  - The second tap on the same element acts: a card, circuit part or wire opens its action sheet, a circuit pin starts a wire, an onboard zone or an optional-pin pad toggles, a board pin closes its info. While a wire waits for its second end, the first tap on a pin connects.
  - The pinned info goes away with a tap elsewhere, a pan, drag, pinch or zoom, Escape, a workspace change or a change of the design, never by a timer.
  - A tap on the empty canvas clears the selection.
  - Code ↔ hardware highlighting: a tap in the code flashes the part on the board, as a click does.
  - Hover handlers stay for mouse and pen and ignore touch.
  - Native `title` texts (#97): holding a control for 500 ms shows its text and does not press it. On something that does nothing else, a badge or a locked button, a tap is enough. Text fields, canvases and repeating arrows keep their own long press.
- **Hit areas in screen pixels:** invisible hit extenders are sized from the current zoom (`r = 12 px / scale`, i.e. 24 px on screen).
  - Wires use `vector-effect: non-scaling-stroke` for their stroke hit area.
  - The 24 px apply below 1024 px and, since #95, at every width where the main pointer is a finger.
  - Pin hit areas overlap when the board is small, so a tap counts for the nearest pin within 12 px. With less than 1 px of difference the one drawn on top wins.
  - Hit areas are re-rendered when a zoom ends and when the viewport class changes.
- **Touch drag model (M-D5):** a one-finger drag on a card pans unless the card is selected; a selected card moves. That prevents accidental moves and keeps one-finger panning. It holds for everything that can be dragged on the canvas: cards, wire ends and segments, optional-pin pads, circuit parts and their wires. A second finger or a `pointercancel` ends every drag and restores the state from before it, for the mouse too.
- **Shield canvas (#96):** the same rules, with these additions for a precise editor:
  - Tools that set a point (route, via, draw, measure, place) aim instead of panning: a crosshair 56 px above the finger shows the point, lifting sets it. A tap sets the point directly, on a pad within 12 px. The view then moves with two fingers; a second finger sets nothing and keeps the draft.
  - The group tool draws its box with the finger, and a tap adds or removes an item.
  - A selected part, graphic or group gets a grip beside it, so the finger does not cover it, and a nudge pad: one grid step (the first one goes to the next grid line), 5 grid steps or 0.1 mm. A tap or a held arrow is one undo step.
  - A context bar at the lower edge holds what the mouse does by right-click, double-click or key: finish, undo the last point, via, knee, rotate, more actions.
  - From 1024 px on, bar, grip and pad show only after a finger touched the canvas.
- **Action parity:** every right-click or key action gets a visible touch path:
  - an action sheet (rotate, delete, info or properties), opened by a long-press or a second tap. It is a bottom sheet below 600 px and a side sheet above. "Duplicate" is not in it: there is no such action with the mouse either;
  - a rotate button in the placement hint bar;
  - the buttons a card shows while it is selected ([i], [↻], [✕]) in place of a separate selection toolbar. A finger can only use them on a selected card.
- **Text input and keyboards:**
  - Form controls are at least 16 px under `coarse`.
  - Serial send and CLI get `enterkeyhint`, `inputmode`, `autocapitalize="off"` and `spellcheck="false"`.
  - The focused input stays visible through `visualViewport`: the Device send bar and the Shield command line move up with the keyboard; sheets, dialogs and the toast end above it.
  - The bottom nav hides while a text field has the focus **and** the keyboard is open (#97). With a hardware keyboard, or after Android's back button, it stays. In `short` it is a rail at the side and never hides.
  - Physical tablet keyboards keep every shortcut, and the help popover lists gestures and shortcuts side by side.
- **Tap tokens (WCAG 2.2):**
  - `--tap-min: 24px` for every interactive element (SC 2.5.8 AA; the spacing exception may apply [24]).
  - `--tap-comfort: 44px` for primary controls under `coarse`: nav, sheet items, primary canvas targets.

### 8.4 Workspace mobile contract

Every workspace declares how it behaves on small screens. This extends the self-contained `WorkspaceDescriptor` from #54 C3 (implemented in #91):

```ts
// src/workspaces/types.ts
export type MobileSupport = 'full' | 'viewer' | 'unsupported';

export interface WorkspaceSection {
  id: string;                          // e.g. 'board', 'monitor'
  labelKey: string;                    // i18n key (EN/DE/SQ)
  icon: string;                        // inner SVG markup, src/workspaces/section-icons.ts
  requires?: readonly CapabilityId[];  // all needed; one missing → section disabled with a hint
  indicator?: 'count' | 'warning';     // Hardware's module count and warning dot
}

export interface WorkspaceMobileSpec {
  support: { compact: MobileSupport; medium: MobileSupport }; // expanded is always 'full'
  sections: readonly WorkspaceSection[];                       // bottom nav, max. 5; fewer than 2 → no nav
  defaultSection?: string;                                     // default: the first one
  requires?: readonly CapabilityId[];                          // one missing → hint in the banner
  hintKey?: string;                                            // required for 'viewer' / 'unsupported'
}
// WorkspaceModule: onSectionChange?(id: string), onViewportChange?({ size }: WorkspaceViewport)
// WorkspaceContext: setSection(id) reports a section the view switched to by itself
```

The table is the target. State after #96: Hardware, Device and Shield as listed; Program declares no sections yet (v0.6), so it has no bottom nav; it is `full` as long as it is only a placeholder card. A section is declared only when tapping it has an effect. No workspace declares `requires` for itself, only the 3D section of Shield does. Device › Flash has none on purpose: an upload into the Demo Stream, the server build, the .hex download and the texts that explain what is missing work without `serial` and `usb`, and every button there checks its own needs.

| Workspace | compact | medium | Sections | Requires |
| :--- | :--- | :--- | :--- | :--- |
| hardware | full | full | board · parts · wiring · code | — |
| device | full | full | monitor (on `medium` with the plotter below it, unless `short`) · plotter · flash | — (Demo Stream works everywhere) |
| shield | full (M-D4) | full | board · 3d (`webgl2`) · phases · check (on `medium` the last two open beside the canvas) | — |
| program (v0.6) | viewer | full | code · api | — |
| enclosure (#80) | viewer | viewer (full after M1) | model (`webgl2`) · print · dfm | `wasm`, `worker` |

The shell is responsible for four things:
1. It renders the top-bar workspace button and sheet from `WORKSPACES`, so every workspace stays reachable at every size.
2. It renders the bottom nav from the active workspace's `sections`, remembers the last section per workspace in `uiSessionStore`, and sets `body[data-ws-section]`. Hardware keeps `data-mobile-view` for its panel CSS, with `setMobileView()` as the only writer of its section.
3. For `viewer` and `unsupported`, it shows a dismissible banner from `hintKey`, such as "View only on small screens, open on a larger screen to edit". It never blocks the workspace.
4. If a requirement is missing, it disables the affected section with a capability hint (§8.6). It never throws.

**Contract test** (`workspace-mobile-contract.test.ts`):
- every registered workspace declares `mobile`;
- section IDs are unique, with at most five sections;
- all `labelKey` and `hintKey` values exist in EN, DE and SQ;
- `viewer` and `unsupported` require a `hintKey`;
- requirement IDs are known capabilities.

With this contract, the Enclosure workspace (#80) registers its mobile behaviour by declaration only, with no shell changes, which is in line with its prerequisite R1 (#54 C3).

### 8.5 CSS architecture

| Option | Pros | Cons |
| :--- | :--- | :--- |
| **A:** keep `03-mobile.css` as one file | No churn | Conflicts keep growing (MF-03); a component's rules stay spread over up to five files |
| **B:** co-locate inside `src/styles/`. Shell rules stay in `03`, component rules move next to their base rules. Optionally split `08-workspaces.css` into per-workspace partials, keeping the same global import order. | One place per component, cascade order unchanged, reviewable with screenshots | A one-time move. The regex CSS tests (`shield-cli-v3.test.ts:447-448`, `settings-presets.test.ts:130-141`) need care. |
| **C:** CSS imported by each (lazy) workspace module | Lazy CSS, true co-location | Changes the cascade order (lazily injected sheets come last), risk of unstyled flashes |

**Recommendation:** use **B** in #90, with pixel-identical screenshots as acceptance.
- Cascade layers (`@layer base, components, workspaces, responsive`) would make overrides independent of specificity; evaluate them inside #90 (M-D8). **Result (#90, 2026-12-23): not recommended.** At least 43 places change their winner, 21 of them in the light theme, because a `responsive` layer beats every theme override (the zoom and resource HUD would turn dark on light phones). The 78 `!important` declarations reverse their layer order, and unlayered lazy styles (AI assistant, doc editor) would beat every layer.
- Consider C later, and only for workspaces that are lazy anyway (Shield, Enclosure).
- New tokens go into `01-base-layout.css`, where the existing token test expects them: `--tap-min`, `--tap-comfort`, `--safe-top`/`--safe-right`/`--safe-bottom`/`--safe-left` (`env()` with `0px` fallbacks; since #97 the only place that reads `env()`, used by the border of the body and by `position: fixed` parts), `--topbar-h`, `--bottomnav-h`.
- Optionally, extend the LOC report to CSS partials as report-only.

### 8.6 Degradation

- **A capability service** (done in #93): `src/services/capabilities.ts` is headless, and `navigator` can be injected for tests.
  - Probes: `serial`, `serialSignals`, `usb`, `hid`, `saveFilePicker`, `compression`, `decompression`, `wasm`, `worker`, `share`, `wakeLock`, `clipboardWrite`. Viewport features stay in `src/ui/layout/viewport.ts`.
  - The `webgl2` probe needs a canvas, so it lives in the UI layer and registers its result with the service.
  - The service replaces `isWebSerialAvailable`, `isWebUsbAvailable`, `isWebHidAvailable` and the ad-hoc checks.
- **Gate by capability, explain by platform:** decisions use capabilities only. A message may name the platform to explain the limit, based on a coarse hint, never to gate a feature. The hint is `navigator.userAgentData?.platform`. Safari does not have it, so the user agent string is the fallback, and `maxTouchPoints` tells an iPad (which claims to be a Mac) from a Mac. The copy:
  - No serial, iOS hint: "Not available on iPhone or iPad (Apple WebKit restriction). Use Demo Stream, or a computer or Android device with Chrome."
  - No serial, Android hint: "Needs Chrome 148 or newer. In-app browsers are not supported; open the page in Chrome."
  - No serial on a desktop: today's text.
  - Android with serial: an "Experimental on Android" badge until the board is verified (M-D9). Since #94 the board says so itself: `flashProfile.androidVerified` in `board.json` holds the date of the successful test (§11, rows 7 to 9). The badge also needs the API the upload uses (`usb` for a USBasp board, else `serial`), and it disables nothing.
- **Flash info modal:** add an Android row (Web Serial 148+, WebUSB yes, WebHID no) and an iPhone / iPad row. Without WebHID, K-Comp V2 needs a manual RESET, because the MCP2221 does not wire DTR/RTS to the reset; boards that reset over DTR/RTS (ESP32-S3) are not affected.
- **Share links:**
  - If a link cannot be decoded, show a toast with the reason (truncated link, or a browser that is too old) instead of only a `console.warn`.
  - Share through `navigator.share` when it is present and no mouse or pen is attached, otherwise the clipboard. Chrome and Edge on Windows have a share sheet too, and copying has to stay the desktop behaviour (§8.8).
- **Saving:** keep picker → download fallback. After a cancelled picker, a toast offers "Download instead" where no mouse or pen is attached (#93). It does no harm if the device test (§11, row 10) shows that the picker works.
- **Wake lock** (done in #94): held while flashing and while monitoring over USB, not while only the Demo Stream runs, and never on a desktop (≥ 1024 px with a mouse or pen). The browser drops it when the page is hidden; it is requested again when the page is back. A refusal (battery saver) is ignored.
- **3D:** if WebGL2 is missing, the 3D section is disabled with a hint; from 1024 px on, the section view (#163) shows instead of the 3D view. If the context is lost while the view is open, the 2D view comes back with a toast, and 3D can be opened again (#96).
- **Enclosure:** run single-threaded WASM in a worker, which needs no COOP/COEP.

### 8.7 Safeguards

| Testable in Vitest/jsdom (deterministic, in CI) | Needs a real browser engine |
| :--- | :--- |
| Breakpoint contract (CSS literal scan against `breakpoints.ts`) | Real layout: overflow, clipping, overlaps |
| Viewport service with mocked `matchMedia` (change events, attributes) | Media and container queries actually matching |
| Workspace mobile contract (declarations, i18n keys) | `touch-action`, pinch, page zoom |
| Shell logic: switching workspaces from the nav, remembering sections, ignoring collapse prefs on compact | Safe areas, virtual keyboard, iOS focus zoom |
| Gesture state machine with synthetic PointerEvents (tap, drag, pinch and long-press priorities) | WebKit behaviour (long-press, callouts) |
| Capability service with an injected `navigator`; choosing the copy | Web Serial and WebUSB with real boards |
| ARIA state (nav `aria-current`, sheet roles, focus trap) | Rendering performance on low-end phones |
| CSS structure assertions (collapse rules only inside `min-width` blocks, inputs ≥ 16 px inside the coarse block) | |

**Tooling:**
- **Now:** #83 turns the zero-dependency CDP audit from this analysis into `scripts/mobile-audit.mjs` (`npm run audit:mobile`). It uses Node 22 built-ins (`fetch`, `WebSocket`) and a local Chrome or Edge, and:
  - runs the viewport matrix;
  - checks horizontal overflow, unreachable or clipped controls, targets below 24 px, inputs below 16 px under touch, and whether the workspace switch is reachable;
  - writes screenshots to a gitignored folder plus a JSON report;
  - supports `--strict`.

  It covers Chromium only. Since #122 it also runs in CI (see M-D7 below). Since #95 a view can tap with a real touch event: `placing`, `actions` and `pin-info` check the hint bar, the action sheet and the pinned info at the touch sizes. Since #96 `shield-selected` places a part with a finger and checks the context bar and the nudge pad. Drags, pinches and long-presses are not part of it; the gesture suites cover them.
- **M-D7 (decided, revisited 2026-12-23 after #91):** the CDP audit stays the only browser tooling, and Playwright is not added.
  - **Why:** iPhones and iPads hardly occur in class (mostly laptops, some Android), so iOS may stay a known gap (§11).
  - **Trial, outside the repo:** the same scenarios, probe and rules ran on Playwright's WebKit 27.2 on Windows (EN, dark, the six touch sizes, 73 scenarios). There were no page errors and no violation that Chrome does not have. One extra "unreachable" report was a button whose edge was 1 px below the nav; it is reachable after scrolling. The screenshots showed one weakness the rules do not cover: buttons without a color variant (#123).
  - **Limits of the trial:** Playwright's WebKit is not iOS Safari. It says nothing about safe areas, the virtual keyboard, focus zoom or long-press, so the device checklist (§11) stays necessary either way.
  - **CI (#122, done 2026-12-23):** the existing audit runs on every pull request and before every deployment, as its own job next to `check`, once per theme. It compares with a small checked-in list of known violations (`scripts/mobile-audit/known-violations.json`, selectors only).
    - **Fails on:** a new violation, a listed one that no longer occurs (so the list only shrinks), a page error, a skipped scenario or a missing browser. A scenario that is not in the list has no known violations.
    - **Not compared:** sizes and screenshots, because fonts differ between Linux and Windows. For the same reason the list comes from a Linux run: when it was recorded it had 60 violations where Windows had 64 (one only on Linux, three only on Windows, each in both themes). `#124` removed 40 of them, `#95` two more.
    - **On failure:** the report and the screenshots are uploaded as an artifact.

### 8.8 Anti-goals

- No native app and no PWA, offline or install work in this epic (M-D12).
- No user-agent gating and no separate "mobile site": capabilities decide.
- No Enclosure modelling on phones (viewer only), and no mobile work on CodeMirror or Blockly before v0.6. Shield editing on phones is in scope (M-D4).
- No new dependencies: no gesture or UI library, no PostCSS. Playwright only through M-D7.
- No visual or behavioural change for desktops ≥ 1024 px with a fine pointer, verified by screenshots.
- Never disable page zoom (`user-scalable=no`, `maximum-scale`), for accessibility.
- The headless core stays viewport-agnostic.
- No orientation lock.

### 8.9 Decisions

Decided by the maintainer on 2026-12-22. All decisions follow the recommendation except `M-D4`, which makes Shield fully editable on phones (see #96).

| ID | Decision | Options | Recommendation | Decided (2026-12-22) |
| :--- | :--- | :--- | :--- | :--- |
| `M-D1` | Size-class thresholds | (a) compact < 600 / medium 600–1023 / expanded ≥ 1024, plus `short` ≤ 500 px; (b) 600 / 960; (c) keep 960 as the only switch | **(a)**. 960 stays the phone/desktop switch until #92. | **(a)** |
| `M-D2` | Medium layout | (a) phone layout first, two panes in #92; (b) desktop layout with collapsible panels | **(a)**. Desktop columns do not fit 600–1023 px (canvas only 365 px at 961). | **(a)** |
| `M-D3` | Workspace navigation on compact | (a) top-bar workspace button + sheet; (b) a "Workspaces" item in the bottom nav; (c) a drawer | **(a)**. The bottom nav stays for sections, and the switcher is in one consistent place at every size. | **(a)** |
| `M-D4` | Shield on phones | (a) viewer only; (b) full editing | **(a)**. Medium gets viewer + light edits. | **(b) full editing** on compact and medium, with precision aids (#96) |
| `M-D5` | Touch drag model | (a) select-then-drag; (b) long-press to drag; (c) immediate drag (today) | **(a)**. That keeps long-press free for the action sheet. | **(a)** |
| `M-D6` | Long-press action sheet | yes / no | **Yes.** It is the only right-click replacement that also works on iOS. | **Yes** |
| `M-D7` | Browser test tooling | (a) zero-dependency CDP audit + device checklist; (b) Playwright as a devDependency (WebKit, CI screenshots); (c) manual only | **(a)** now. Revisit (b) after #91, with explicit approval. | **(a)**; confirmed 2026-12-23 after a WebKit trial (§8.7), audit runs in CI since `#122` |
| `M-D8` | CSS organisation | (a) co-locate inside `src/styles/` (optional per-workspace partials); (b) (a) plus cascade layers (`@layer`) right away; (c) CSS imported by lazy workspace modules; (d) keep today's layout | **(a)**. Evaluate `@layer` inside #90; consider (c) later, for lazy workspaces only. | **(a)** |
| `M-D9` | Android flashing | (a) hidden; (b) visible with an "experimental" badge after per-board verification; (c) on by default | **(b)** | **(b)** |
| `M-D10` | `interactive-widget=resizes-content` | add / don't add | **Not now.** `visualViewport` handling works in both engines; revisit after device tests. | **Not now** |
| `M-D11` | Tap-target goal | (a) 24 px minimum everywhere, 44 px for primary controls under coarse pointers; (b) 44 px for everything under touch; (c) 24 px only | **(a)** | **(a)** |
| `M-D12` | PWA (manifest, offline, install) | now / later | **Later**, as a separate concept | **Later** |

---

## 9. Implementation Plan

### 9.1 Principles and standard gates

- **One ticket = one change set.** Bugfixes (B), behaviour-preserving refactorings (R) and features (F) are never mixed (AGENTS §3). Every bugfix adds a regression test (AGENTS §3.4).
- **Standard gates for every iteration:**
  - `npm run check:arch`;
  - `npm run i18n:check`, plus `node scripts/i18n-tool.mjs unused --strict` when keys change;
  - the listed `npx vitest run …` suites;
  - `npm run build`;
  - `npm run check` before handover, for CI parity.
- **UI gates, from #83 on:** `npm run audit:mobile -- --strict` across the §1 matrix. Desktop screenshots at 1024 and 1440 stay unchanged unless the ticket says otherwise. Until the last fix ticket lands, main still has known violations, so plain `--strict` fails. Instead, run the audit once before the change, copy `mobile-audit-report/report.json` to `mobile-audit-report/baseline.json`, and after the change run `npm run audit:mobile -- --baseline=mobile-audit-report/baseline.json --strict`. That run fails only on regressions; its diff lists the fixed violations and the changed screenshots. CI checks the same scenarios against `scripts/mobile-audit/known-violations.json` (§8.7): a ticket that fixes listed violations deletes them from that file in the same change.
- **Conventions:** translations go through `node scripts/i18n-tool.mjs set … --en --de --sq`. New files get SPDX headers; new TS files stay within the LOC budget. No new dependencies.

### 9.2 Sequence and dependencies

| Stage | Tickets (in order) | Goal |
| :--- | :--- | :--- |
| 0: Stop the bleeding (bugfixes) | `#81` → `#82` → `#83` (tooling) → `#84` → `#85` → `#86` → `#87`; side bugs `#98`, `#99` at any time | No traps, no unreachable controls, robust pinch, touch-sized controls |
| 1: Foundation (refactors) | `#88` → `#89` → `#90` | A single source for breakpoints, a gesture helper, co-located CSS |
| 2: Mobile shell | `#91` → `#92`, `#93` (before `#94`) | Workspace contract, size classes, sheets, capability copy |
| 3: Workspace by workspace | `#94` Device → `#95` Hardware → `#96` Shield → `#97` accessibility, keyboard, safe areas | A complete mobile design per workspace |

Cross-dependencies:
- `#88` touches the same fields as `#54` C2. Decided 2026-12-22: `#88` came first and moved only `mobileView` and `needsMobileFit` to `uiSessionStore`; C2 keeps the slices, the other nine fields and `boardSvgEl` / `svgCache`.
- `#91` should land with or after `#54` C3 (self-contained descriptor), which is also prerequisite R1 of `#80`.
- `#92` needs `#88`, `#90` and `#91`.
- `#94` needs `#91` and `#93`.
- `#95` needs `#89` and `#92`.
- `#96` needs `#89`, `#91` and `#92` (sheets for tools and properties).

### 9.3 Iterations

#### `#81` B1 · Workspace dead end and interim switcher · `P0`
- **Fixes:** MF-02, MF-01 (interim), part of MF-20.
- **Files:** `src/ui/app-events.ts`, `src/ui/dom-utils.ts`, `src/workspaces/shell.ts`, `src/styles/03-mobile.css`, one i18n key for the menu group.
- **Change:**
  - A bottom-nav tap while another workspace is active first calls `activateWorkspace('hardware')`. This reuses the existing `ui → workspaces` import in `app-events.ts`, so no new module edge appears in the DAG.
  - The ⋯ popover gets a "Workspaces" group rendered from `WORKSPACES`, with the same handler as the tablist and `aria-current` on the active entry.
  - #91 replaces this later.
- **Acceptance:** at 360×640, 390×844 and 768×1024, every workspace is reachable and every nav button leads to the matching Hardware panel. Nothing changes at ≥ 961 px.
- **Tests:** a new `src/__tests__/mobile-shell.test.ts` (jsdom):
  - activate `device`, click `.mnav-btn[data-mview="parts"]`;
  - expect `activeWorkspace === 'hardware'`, `#workspace` not hidden and `body.dataset.mobileView === 'parts'`;
  - expect the ⋯ group to list every registered workspace.

#### `#82` B2 · Focus-mode collapse leak · `P0`
- **Fixes:** MF-03.
- **Files:** `src/styles/06-usability-info.css`: wrap the collapse rules at L18-23 in `@media (min-width: 961px)`.
- **Acceptance:** with `kcomp_layout_v2 = {sc: true, ic: true}` saved, Parts, Wiring and Code show content at 390×844. At ≥ 961 px, collapsing and its persistence work as before.
- **Tests:**
  - a CSS structure test: the collapse selectors only appear inside a `min-width: 961px` block;
  - a jsdom roundtrip: the prefs are unchanged after a compact session.

#### `#83` T1 · Mobile audit script · `P1`
- **Files:**
  - `scripts/mobile-audit.mjs` (new), with helpers in `scripts/mobile-audit/` if it exceeds 450 LOC;
  - `package.json` (a `scripts` entry only);
  - `.gitignore` (the output folder);
  - `scripts/scripts.test.mjs`;
  - a Task → Files row in `docs/ARCHITECTURE.md`.
- **Change:** the zero-dependency CDP driver from this analysis. It:
  - finds Chrome or Edge (override with `--chrome=<path>`);
  - starts or attaches to the dev server;
  - runs the matrix;
  - writes screenshots and `report.json`.

  `--strict` exits non-zero on violations, and `--only=<regex>` limits the scenarios.
- **Acceptance:** on current `main` it reproduces the §3 numbers (the baseline) and runs on Windows and Linux with Node 22.
- **Tests:** the pure evaluation logic (thresholds, report diff) is covered in `scripts/scripts.test.mjs`. The browser run stays manual.

#### `#84` B3 · Phone overflow I: shell · `P1`
- **Fixes:** MF-04, MF-05, MF-19.
- **Files:** `src/styles/03-mobile.css`, `04-workbench-themes.css`, `06-usability-info.css`, `07-multiboard-charter.css`.
- **Change:**
  - Rebalance the compact topbar: `min-width: 0` plus ellipsis, and below 400 px the board and preset selects become compact controls or move into the ⋯ menu.
  - The ⋯ and help popovers get `max-height: calc(100dvh - var(--topbar-h) - safe areas)`, `overflow-y: auto` and `overscroll-behavior: contain`, and their width is capped at `100vw - 16px`.
- **Acceptance (audit):** no topbar overlaps at 360–412 px, and no unreachable items in ⋯ or help at 360×640 and 844×390. Desktop is unchanged.
- **Tests:** the `settings-presets.test.ts` font-size scan stays green; run the audit with `--only=menu|topbar`.

#### `#85` B4 · Phone overflow II: Device and Shield stages · `P1`
- **Fixes:** MF-06, MF-07, the DE/SQ stepper overflow.
- **Files:** `src/styles/08-workspaces.css`: the Device ≤ 1020 rows and stage overflow, and the Shield ≤ 860 grid, rail slot and stepper.
- **Change:**
  - Device: the compact stage scrolls (`overflow-y: auto`), and panes get a `min-height` instead of fixed rows.
  - Shield ≤ 860: `grid-template-columns: minmax(0, 1fr)`, `.shield-rail-slot { min-width: 0 }`, and the stepper wraps or scrolls horizontally.
  - Keep `align-items: stretch` and the `.shield-header-bar` rule that `shield-cli-v3.test.ts:447-448` asserts.
- **Acceptance (audit):** no clipped or unreachable controls in Device or Shield at any of the nine sizes (canvas areas excepted). The Shield body is never wider than the viewport, and the DE/SQ stepper stays inside the viewport.
- **Tests:** `npx vitest run shield-cli-v3 shield-shell device-workspace`; audit.

#### `#86` B5 · Touch canvas robustness · `P1`
- **Fixes:** MF-09, MF-18 (hit areas).
- **Files:** `src/ui/workbench/events.ts`, `src/ui/workbench/wires/wire-svg.ts`, `src/ui/workbench/wires/wire-drag.ts`, `src/ui/workbench/board-layer.ts`.
- **Change:**
  - A second pointer cancels a running wire or card drag, restores the wire or card, and starts the pinch. This replaces the `!state.dragWire` guard at `events.ts:193` with an explicit cancel.
  - Hit sizes are computed in screen pixels from the current zoom (at least 24 px) and refreshed when a zoom ends and when the viewport class changes.
- **Acceptance:**
  - In the gesture suite, a pinch that starts on a rewire handle changes the viewBox and leaves the wire unchanged.
  - At Fit on a 390 px phone, handle and pin hit areas are at least 24 px on screen.
- **Tests:**
  - a new `src/__tests__/workbench-touch.test.ts` with jsdom PointerEvent sequences: handle down, second pointer down → `state.dragWire === null`, pinch active, wire restored;
  - a unit test for hit size versus zoom.

#### `#87` B6 · Coarse-pointer quick wins · `P1`
- **Fixes:** MF-12, MF-13, the sizing part of MF-15.
- **Files:** `src/styles/01-base-layout.css` (the `--tap-min` and `--tap-comfort` tokens), and one `@media (pointer: coarse)` block at the end of each of the partials `03`–`08`.
- **Change:** under `coarse`, at every width:
  - interactive controls are at least 24 px (with the spacing exception where it applies);
  - nav and menu items are 44 px;
  - form controls are at least 16 px.
- **Acceptance (audit with touch on):**
  - at 360–1024 px, no targets below 24 px without a spacing exception, and no form controls below 16 px;
  - no new overflow at 1024×768;
  - fine-pointer desktop screenshots unchanged.
- **Tests:**
  - `settings-presets.test.ts` (tokens stay in `01`);
  - a new CSS structure test: the coarse blocks set `font-size` ≥ 16px for `input`, `select` and `textarea`.

#### `#98` S1 · Raw `bguide.filterL*` keys (side bug) · `P2`
- **Files:** `src/ui/patterns/guide-modal.ts:123`; i18n through `i18n-tool`.
- **Acceptance:** the filter chips show translated labels in EN, DE and SQ.
- **Tests:** a render test: no text node matches `/\bbguide\./`.

#### `#99` S2 · Program target version (side bug) · `P2`
- **Files:** `src/workspaces/views/program-view.ts:23`.
- **Change:** use the descriptor's `targetVersion`.
- **Tests:** the view renders `v0.6` from the registry.

#### `#88` R1 · Breakpoint and viewport single source; viewport policy out of the core · `P2`
- **Fixes:** MF-16, MF-17.
- **Files:**
  - new: `src/ui/layout/breakpoints.ts`, `src/ui/layout/viewport.ts`;
  - core: `src/core/state.ts` (remove `isMobileViewport`; move `mobileView` and `needsMobileFit` to `uiSessionStore`), `src/core/hardware/mutations.ts`, `src/core/persistence.ts`;
  - callers: `src/main.ts`, `src/ui/app-events.ts`, `src/ui/board-switcher.ts`, `src/ui/chrome-prefs.ts`, `src/ui/inspector/catalog-panel.ts`, `src/ui/circuit/index.ts`, `src/ui/workbench/component-cards.ts`, `src/ui/workbench/wires/wire-svg.ts`, `src/ui/dom-utils.ts`;
  - `scripts/boundary-rules.mjs` (lower the ratchets).
- **Change:** a viewport service with change events, and `uiSessionStore` as the only owner of the mobile view. The core emits domain events. The thresholds stay at 960 and 1280, so nothing changes visibly.
- **Acceptance:**
  - no `innerWidth` outside `viewport.ts`, and no viewport knowledge in the core;
  - the `[STATE-RATCHET]` ceiling and the `[HEADLESS+]` baselines are lowered;
  - audit results and desktop screenshots are identical.
- **Tests:**
  - new `viewport-service.test.ts` (mocked `matchMedia`);
  - new `breakpoints-contract.test.ts` (CSS literal scan with an allowlist);
  - all existing suites stay green.

#### `#89` R2 · Gesture helper extraction · `P2`
- **Files:** `src/ui/input/gestures.ts` (new), `src/ui/workbench/events.ts`.
- **Change:** move pointer tracking and the pan/pinch/drag thresholds (`events.ts:24-96`, `:189-237`) into a reusable state machine. Behaviour stays identical, including the #86 fix.
- **Acceptance:** the gesture suite gives identical results, and `events.ts` gets shorter.
- **Tests:**
  - new `gestures.test.ts`: tap, drag threshold, pinch priority, long-press and double-tap, with synthetic PointerEvents and fake timers;
  - `workbench-touch.test.ts` stays green.

#### `#90` R3 · Responsive CSS co-location · `P2`
- **Files:** `src/styles/03`–`08` (moves only); optional new partials `src/styles/workspaces/{device,shield,program}.css`, imported from `style.css` in the same order.
- **Change:** move the responsive rules next to their components. Where the regex CSS tests are affected by a move, migrate them to structural assertions.
- **Acceptance:**
  - no visual differences across the full audit matrix, plus desktop 1024 and 1440, in both themes;
  - `03-mobile.css` contains shell rules only.
- **Tests:** the `shield-cli-v3` and `settings-presets` suites; the breakpoint contract.
- **Decision:** M-D8.

#### `#91` F1 · Workspace mobile contract and workspace-aware navigation · `P1`
- **Fixes:** MF-01 (final), the navigation part of MF-14, MF-20 (nav).
- **Files:**
  - `src/workspaces/types.ts`, `registry.ts`, `shell.ts`;
  - `index.html` (the static `#mobileNav` becomes a slot);
  - `src/ui/layout/sheet.ts` (new, the bottom-sheet primitive; `src/ui/patterns/` holds the lazy-loaded pattern guide);
  - `src/ui/dom-utils.ts`, `src/ui/app-events.ts`, `src/styles/03-mobile.css`;
  - i18n keys for sections and hints.
- **Change:** a `WorkspaceMobileSpec` on each descriptor (§8.4).
  - The shell renders the top-bar workspace button and sheet (replacing the #81 interim group) and the section nav.
  - It shows the viewer banner where declared.
  - Hardware's sections map 1:1 to today's views.
- **Acceptance:**
  - on compact and medium, every workspace is reachable from the top bar;
  - the nav shows the active workspace's sections with `aria-current`;
  - Hardware behaves as before;
  - Enclosure (#80) can register by declaration alone.
- **Tests:** new `workspace-mobile-contract.test.ts`; `mobile-shell.test.ts` extended (section switching, sections remembered per workspace).

#### `#92` F2 · Size classes, medium band and short-height chrome · `P1`
- **Fixes:** MF-10, MF-14, the layout part of MF-15.
- **Files:**
  - `src/ui/layout/breakpoints.ts` (600, 1024, 500);
  - the responsive blocks in `src/styles/*`;
  - `src/ui/layout/sheet.ts` (adds the side sheet);
  - the Hardware stage overlays;
  - `src/ui/inspector/onboard-strip.ts` (made collapsible).
- **Change:**
  - Switch to compact/medium (M-D1, M-D2).
  - Medium shows Hardware in two panes (canvas plus side sheet), with the switcher in the top bar.
  - `short` mode: compact top bar, nav as a side rail in landscape, warnings chip, collapsible onboard strip.
  - Container queries for the catalog, inspector cards, Device panes and the Shield side panel.
- **Acceptance:**
  - with the demo preset, the canvas is ≥ 60 % of the viewport height at 360×640 and ≥ 55 % at 844×390;
  - 768×1024 shows the canvas plus a side sheet;
  - nothing is clipped across the matrix;
  - fine-pointer desktops ≥ 1024 px are unchanged.
- **Tests:** the breakpoint contract (the allowlist shrinks), the viewport service, the audit.
- **Result (2026-12-23):** canvas height with the demo preset, before → after (the board view; at 768×1024 with the Parts pane open, which is the start state):

  | Size | Before | After |
  | :--- | :--- | :--- |
  | 360×640 | 47 % | 75 % |
  | 844×390 | 35 % | 75 % |
  | 768×1024 | one panel at a time | 70 % next to the Parts pane, 75 % with the pane closed |

  Different from the plan:
  - The `short` top bar is 44 px high instead of 40 px, so the workspace tabs keep their touch size.
  - The medium pane is not a sheet but part of the layout: canvas and pane stay usable side by side, "Board" closes the pane. It starts open on Parts, except in `short`. The side sheet is for lists that are opened briefly (warnings).
  - The onboard strip also folds on `medium` when the stage is 400 px wide or less, which is the case at 600 px next to an open pane.

#### `#93` F3 · Capability service and degradation UX · `P1`
- **Fixes:** MF-23, MF-27, MF-28.
- **Files:**
  - `src/services/capabilities.ts` (new);
  - `src/services/device-transport.ts`, `src/services/flash/web-hid-types.ts`, `src/services/flash/web-usb-types.ts` (these delegate to the service);
  - the Device panels and `device-flash-info-modal.ts`;
  - `src/core/persistence.ts` (returns a reason when decoding fails; the UI shows the toast);
  - `src/ui/project-actions.ts`, the share action;
  - i18n.
- **Acceptance:**
  - with capabilities removed (simulated iOS), the copy names the platform limit and offers Demo Stream;
  - Android without serial shows the Chrome 148 and in-app-browser hint;
  - an invalid `#cfg=` link shows a toast;
  - no feature is gated by user agent.
- **Tests:**
  - new `capabilities.test.ts` (injected `navigator`) and copy selection;
  - a decode-failure test (truncated payload → reason);
  - a save-fallback test.
- **Result (2026-12-23):** as planned, with the changes marked in §8.6 (platform hint, share sheet, "Download instead", reset without WebHID). In addition:
  - Decoding fails as `damaged` or `unsupported`. A `DecompressionStream` without the `deflate-raw` format counts as missing.
  - There is only one toast element, so at the start the reason and "restored from auto-save" share it, with "New Design" as the action. Below 1024 px a toast may now use its full width.
  - Checked in Chrome with iOS and Android user agents and without the three USB APIs (360×640, 844×390, 768×1024; EN, DE, SQ). Not checked on real devices: §11, rows 10 and 11.
  - Known limits: Chrome 138–147 on Android has Web Serial for Bluetooth only, which no probe can tell apart (the flash info says so). Over plain `http://` in a LAN all three APIs are missing on every device; Android then shows the Chrome 148 hint, and only the flash info names the insecure context.

#### `#94` F4 · Device on compact and medium · `P1`
- **Fixes:** the rest of MF-06, MF-22 (Device), MF-26.
- **Files:** `src/workspaces/views/device/**`, `src/workspaces/registry.ts` (sections), the Device CSS partial.
- **Change:**
  - Sections Monitor, Plotter and Flash, with panes that scroll safely.
  - The send bar follows `visualViewport`.
  - The plotter gets `touch-action` and touch measuring through the gesture helper.
  - A wake lock is held while flashing or monitoring.
  - Android flashing gets an "experimental" badge until it is verified per board (M-D9).
- **Acceptance:**
  - every Device control is reachable at every matrix size;
  - on a real Android phone, monitor and plotter work with K-Comp V2 and ESP32-S3;
  - the send bar stays visible with the keyboard open.
- **Tests:** section and viewport unit tests; the wake-lock lifecycle with a fake `navigator.wakeLock`; plotter gesture tests.
- **Result (2026-12-23):** as planned, except:
  - On `medium`, Monitor shows the plotter below it unless the window is `short`. Flash shows the log below its tools, because build and upload messages end up there. The connection group and the banners stay in every section.
  - Flash has no `requires` (§8.4), and the plotter has `touch-action: pan-y` (§8.3).
  - Touch in the plotter: a drag measures, a tap clears the measurement or pins the value cursor, a second finger or a page scroll gives the previous measurement back. The mouse behaves as before.
  - The send bar gets a bottom margin of the covered height. The log gives up the room down to 96 px, then the page scrolls. The telemetry strip hides meanwhile: its pills wrap as the values change and would move the bar under the finger. Send keeps the keyboard open.
  - **Simulated only:** Chrome with touch emulation at 360×640, 390×844, 844×390 and 768×1024, a mocked `visualViewport` as the keyboard, an Android user agent, uploads into the Demo Stream.
  - **Open:** the acceptance point on a real Android phone (§11, rows 2, 7 to 9, 12 and 16). All boards show the badge until then.

#### `#95` F5 · Hardware touch interaction model · `P1`
- **Fixes:** MF-11, MF-24, MF-25, the help content in MF-19.
- **Files:**
  - `src/ui/workbench/**` (board layer, cards, card chrome, wires, placement hint bar);
  - `src/ui/circuit/**`;
  - `src/ui/inspector/catalog-panel.ts`;
  - `src/ui/app-events.ts` (code ↔ hardware highlighting);
  - the help popover content;
  - i18n.
- **Change:**
  - Under `(hover: none)`, tap-to-inspect replaces hover information.
  - Select-then-drag (M-D5).
  - A long-press action sheet for modules, discrete parts and schematic wires: rotate, delete, info (M-D6).
  - A ↻ button in the placement hint bar.
  - The help popover lists gestures.
- **Acceptance:**
  - every action in MF-25 works with touch alone;
  - no information is hover-only;
  - the gesture suite shows no accidental card moves while panning.
- **Tests:** jsdom gesture tests: a tap selects, a second tap activates, a long-press opens the sheet, a drag on an unselected card pans.
- **Result (2026-12-23):** as planned, except:
  - The pointer type of the event replaces `(hover: none)` as the switch, and the rules for the second tap are in §8.3.
  - The action sheet also covers workbench wires (reset the route, disconnect an optional pin, then the actions of their module) and optional-pin pads (those of their module, by long-press). Onboard zones and DIP switches have none, they only toggle.
  - Android opens the context menu itself on a long-press. The canvas swallows it after a touch or a held pen, so only the sheet opens; the sheet ignores the click that ends the long-press.
  - All drags of the Hardware canvas run on one controller (`src/ui/input/drags.ts`). That also finishes the rest of `#86`: optional-pin pad, circuit pin wire, circuit part and circuit wire segment stop on a second finger and go back.
  - Changed for the mouse: every drag starts after 4 px (3, 3.5, 4.5 or 5 px before, 3 SVG units for circuit parts), and a `pointercancel` restores instead of keeping the last position.
  - ↻ in the hint bar keeps a free ghost beside the board when the turned part would overlap it.
  - The two selection stores (modules, circuit) stay; `canvas-selection.ts` keeps them exclusive for touch. *(Merged into one selection for every kind of input in #54 C2.)*
  - Reusable for #96: `drags.ts`, `touch-model.ts` and `action-sheet.ts` in `src/ui/input/` know nothing about the Hardware canvas.
  - **Simulated only:** touch events sent through the DevTools protocol to desktop Chrome at 390×844, 844×390, 600×960 and 1024×768, plus the jsdom suites. Desktop Chrome does not open the context menu of Android by itself; that path is covered with synthetic events only.
  - **Open:** a real Android phone (§11, rows 5 and 17). Native `title` tooltips outside the canvas came with #97.

#### `#96` F6 · Shield touch and compact editing · `P1`
- **Fixes:** MF-08, MF-07 (compact UX).
- **Files:** `src/workspaces/views/shield/interaction.ts`, the Shield tool rail, properties and layer panels, the Shield layout CSS, `src/workspaces/registry.ts` (mobile spec).
- **Change:**
  - Pointer-Events pan and pinch through the gesture helper, with `touch-action: none` on `.shield-canvas`.
  - Full editing on compact and medium (M-D4):
    - the tool rail becomes a bottom toolbar;
    - properties and layers open in sheets;
    - phases, coach and DRC become sections.
  - Precision aids:
    - snap to grid;
    - a nudge pad with a selectable step size;
    - zoom to selection;
    - an offset drag handle, so the finger does not cover the part.
  - Select-then-drag (M-D5) and the long-press action sheet (M-D6), as in Hardware.
- **Acceptance:**
  - every Shield editing tool is reachable and usable at 360×640 and 390×844;
  - a part can be positioned to the grid step with the nudge pad alone;
  - a pinch zooms the canvas, never the page (`visualViewport.scale` stays 1);
  - desktop is unchanged.
- **Tests:** interaction unit tests with synthetic pointers (pan, pinch, select-then-drag, nudge); `shield-cli-v3` stays green.
- **Result (2026-12-23):** as planned, with these decisions and differences:
  - The mouse keeps its immediate drag. Only `pointercancel` is new for it: it restores instead of committing.
  - Tools that set a point aim with one finger instead of panning (§8.3).
  - "Phases, coach and DRC" became two sections, Phases and Check. Opening Check does not change the phase; a tap on an issue moves the canvas there and, on a phone, switches to Board.
  - Properties, tool options, parts, grid and view (layers, solder side, 2.5D stack-up, replaced by the section view in #163, command line) are sheets that show the desktop panels again, so both layouts have the same controls.
  - "Desktop unchanged" holds from 1024 px on. Between 861 and 1023 px the columns gave way to the tablet layout, with a mouse too, as in Hardware since #92.
  - The command line starts closed below 1024 px, also in the Professional preset.
  - The bar above the canvas has its own ↶ ↷ for the Shield history; since #130 the topbar buttons act on it too while Shield is open.
  - Canvas share of the window: 360×640 from 155 to 423 px in height; 844×390 from below the fold to 293 px.
  - **Simulated only:** touch events sent through the DevTools protocol to desktop Chrome at 360×640, 390×844, 844×390, 768×1024 and 1024×768, a context lost through `WEBGL_lose_context`, plus the jsdom suites.
  - **Open:** a real phone (§11, row 15 and the Shield part of row 5). The command line above the on-screen keyboard came with #97.

#### `#97` F7 · Accessibility, safe areas and virtual keyboard · `P2`
- **Fixes:** MF-18 (refit), MF-20, MF-21, MF-22.
- **Files:** the shell, the sheet primitive, `src/styles/01-base-layout.css` (safe-area tokens), `03-mobile.css`, and the viewport service (refit on orientation change).
- **Change:**
  - `aria-current` and a labelled nav landmark.
  - Focus is trapped in sheets and restored when they close.
  - Safe-area insets on all edges.
  - `visualViewport` keyboard handling for stage inputs.
  - The board refits when the size class or orientation changes.
- **Acceptance:**
  - a manual keyboard and screen-reader pass over the shell;
  - items 1–6 of the §11 checklist pass on iPhone and Android.
- **Tests:** ARIA state tests in jsdom; the refit trigger in the viewport service.
- **Result (2026-12-23):** as planned, with these decisions and differences:
  - `aria-current` and the nav label were there since #91. Missing were the rest of the landmarks, the names of buttons that show only a sign, and live regions that fit: the toast is one now, the whole stage no longer is.
  - The page behind a sheet is `inert`. The ⋯ menu is no dialog: it takes the focus, gives it back to its button, and Tab may leave it.
  - Safe areas are one border around the body in the colour of topbar and nav, not a padding per bar. It is 0 px wide on devices without insets.
  - The refit applies to a view nobody has moved. A view moved or zoomed by hand keeps its middle, and "Board" with modules around it stays.
  - The keyboard never triggers a refit: neither the Shield drawing nor the Hardware board moves while typing.
  - `title` texts by touch (§8.3) came in addition.
  - The dialogs (settings, info, guide, about, lab sheet) keep clear of safe areas and keyboard, but their focus handling concerns the desktop as well and came with #131 (done 2026-12-23).
  - **Simulated only:** a mocked `visualViewport`, overridden safe-area insets and touch events in desktop Chrome, plus the jsdom suites. No browser on a computer opens an on-screen keyboard.
  - **Open:** the acceptance on devices, §11 rows 1–6, and the screen reader pass.

---

## 10. Proposed Backlog Rows

New section in `docs/BACKLOG.md`, after "Epic — Enclosure & 3D-Print Workspace". `#98` and `#99` go under "New Findings & Notes". Once the rows are in `BACKLOG.md`, the backlog is the source of truth for their status; this section stays as the original proposal.

```markdown
## Epic — Mobile UI (Phones & Tablets)

> **Concept:** [`docs/MOBILE_UI_CONCEPT.md`](./MOBILE_UI_CONCEPT.md) (draft 2026-12-22, analysis + plan, no code yet).  
> **Decisions:** `M-D1`–`M-D12` decided 2026-12-22 (concept §8.9); all follow the recommendation except `M-D4` (full Shield editing on phones, `#96`). No new dependencies (`M-D7`: CDP audit now, Playwright only with explicit approval).

| ID | Prio | Area | Description | Status |
| :--- | :--- | :--- | :--- | :--- |
| `#81` | `P0` | UI / Mobile / Shell | **Mobile workspace dead end & interim switcher:** On ≤ 960 px, a bottom-nav tap while Device/Shield/Program is active returns to Hardware (`activateWorkspace('hardware')` via the existing `app-events.ts` edge), and the ⋯ popover lists all workspaces with `aria-current`. Fixes MF-02, MF-01 (interim). Test: `mobile-shell.test.ts` (jsdom). | `open` |
| `#82` | `P0` | UI / Mobile / Layout | **Focus-mode collapse leaks into the phone layout:** Scope `.sidebar-collapsed` / `.inspector-collapsed` (`06-usability-info.css:18-23`) to `min-width: 961px`, so saved desktop prefs (`kcomp_layout_v2`) never blank Parts/Wiring/Code; prefs stay untouched. Fixes MF-03. Tests: CSS structure + prefs roundtrip. | `open` |
| `#83` | `P1` | Tooling / QA | **Zero-dependency mobile audit script:** Promote the CDP audit to `scripts/mobile-audit.mjs` (`npm run audit:mobile`, Node 22 built-ins + local Chrome/Edge, gitignored output): viewport matrix, overflow / unreachable / tap-target / input-size checks, screenshots, JSON report, `--strict`. Pure evaluation logic covered in `scripts/scripts.test.mjs`. | `open` |
| `#84` | `P1` | UI / Mobile / Shell | **Phone overflow I (shell):** Topbar fits at 360 px (no overlaps, undo/redo visible); ⋯ and help popovers get `max-height`, internal scroll and safe-area-aware sizing. Fixes MF-04, MF-05, MF-19. Acceptance via `#83` at 360×640, 390×844, 844×390; desktop screenshots unchanged. | `open` |
| `#85` | `P1` | UI / Mobile / Device + Shield | **Phone overflow II (stages):** Device compact stage scrolls instead of clipping (plotter reachable at all matrix sizes incl. 961–1020); Shield ≤ 860 uses `minmax(0,1fr)` + `.shield-rail-slot { min-width: 0 }` and a wrapping phase stepper (DE/SQ), keeping the `shield-cli-v3.test.ts` CSS assertions green. Fixes MF-06, MF-07. | `open` |
| `#86` | `P1` | UI / Mobile / Hardware | **Touch canvas robustness:** A second pointer always wins (pinch cancels a running wire/card drag and restores it); wire and pin hit areas are sized in screen pixels (≥ 24 px at any zoom) and re-rendered on viewport-class change. Fixes MF-09, MF-18 (hit areas). Tests: jsdom PointerEvent sequences + hit-size unit test. | `open` |
| `#87` | `P1` | UI / Mobile / Input | **Coarse-pointer quick wins:** `@media (pointer: coarse)` blocks with tap tokens (`--tap-min` 24 px, `--tap-comfort` 44 px) and ≥ 16 px form controls at every width (incl. tablets in landscape). Fixes MF-12, MF-13, MF-15 (sizing). Acceptance: `#83` reports 0 targets < 24 px and 0 inputs < 16 px under touch; mouse desktop unchanged. | `open` |
| `#88` | `P2` | Architecture / UI Layout | **Breakpoint & viewport single source (refactor, no visual change):** `src/ui/layout/breakpoints.ts` + `viewport.ts` (matchMedia service with change events) replace `isMobileViewport()` and all `innerWidth` checks; core emits domain events instead of mobile UI decisions (`mutations.ts`, `persistence.ts`); breakpoint contract test with a shrinking allowlist; ratchets lowered. Coordinate with `#54` C2. Fixes MF-16, MF-17. | `open` |
| `#89` | `P2` | Architecture / UI Input | **Gesture helper extraction (refactor):** Move pointer tracking and pan/pinch/drag thresholds from `workbench/events.ts` into `src/ui/input/gestures.ts` (tap slop, drag threshold, pinch priority, long-press, double-tap) with state-machine unit tests; behaviour identical. Prepares `#95`, `#96`. | `open` |
| `#90` | `P2` | UI / CSS | **Responsive CSS co-location (refactor):** Move component responsive rules next to their base rules, keep `03-mobile.css` for the shell only, optionally split `08-workspaces.css` per workspace (same global order); evaluate `@layer`. Acceptance: 0 visual diffs across the `#83` matrix + desktop, both themes. Decision `M-D8`. | `open` |
| `#91` | `P1` | UI / Mobile / Workspaces | **Workspace mobile contract & workspace-aware navigation:** `WorkspaceMobileSpec` (support per size class, sections, required capabilities, hint key) on `WorkspaceDescriptor`; the shell renders the section nav and a top-bar workspace button + bottom sheet (replaces the `#81` interim); viewer banner; contract test. Lands with/after `#54` C3; Enclosure (`#80`) declares compact `viewer`. | `open` |
| `#92` | `P1` | UI / Mobile / Layout | **Size classes, medium band & short-height chrome:** compact < 600 / medium 600–1023 / expanded ≥ 1024 + `short` ≤ 500 px (`M-D1`, `M-D2`); side sheets; medium two-pane Hardware; stage chrome priorities (warnings chip, collapsible onboard strip); container queries for panels. Fixes MF-10, MF-14, MF-15 (layout). Needs `#88`, `#90`, `#91`. | `open` |
| `#93` | `P1` | Services / Device / UX | **Capability service & degradation UX:** `src/services/capabilities.ts` consolidates `isWeb*Available` and adds probes (setSignals, share, wake lock, decompression); copy chosen by capability with an optional platform explanation (iOS = WebKit, Android Chrome ≥ 148 experimental, in-app browsers); Android row in the flash info; share-link failure toast; save fallback; Web Share. Fixes MF-23, MF-27, MF-28. | `open` |
| `#94` | `P1` | UI / Mobile / Device | **Device on compact & medium:** sections Monitor / Plotter / Flash, scroll-safe panes, keyboard-aware send bar (`visualViewport`), plotter `touch-action` + touch measure, wake lock while flashing/monitoring, Android flashing behind an "experimental" badge after per-board verification (`M-D9`). Fixes MF-06 (rest), MF-22 (Device), MF-26. Needs `#91`, `#93`. | `open` |
| `#95` | `P1` | UI / Mobile / Hardware | **Hardware touch interaction model:** tap-to-inspect replaces hover under `(hover: none)`, select-then-drag (`M-D5`), long-press action sheet for modules, discrete parts and schematic wires (`M-D6`), rotate in the placement hint bar, gestures in the help popover. Fixes MF-11, MF-24, MF-25. Needs `#89`, `#92`. | `open` |
| `#96` | `P1` | UI / Mobile / Shield | **Shield touch & compact editing:** Pointer-Events pan/pinch on the 2D canvas (`touch-action: none`, never page zoom); full editing on compact and medium (`M-D4`): tool rail as a bottom toolbar, properties/layers in sheets, precision aids (snap, nudge pad, zoom to selection, offset drag handle), select-then-drag and long-press sheet as in Hardware. Fixes MF-08. Needs `#89`, `#91`, `#92`. | `open` |
| `#97` | `P2` | UI / Mobile / A11y | **Accessibility, safe areas & virtual keyboard:** nav `aria-current` + landmark label, sheet focus management, safe-area tokens on all edges, `visualViewport` handling for stage inputs, refit on orientation change; final pass with the real-device checklist (concept §11). Fixes MF-18 (refit), MF-20, MF-21, MF-22. | `open` |
```

Rows for "New Findings & Notes":

```markdown
| `#98` | `P2` | UI / i18n | **Raw i18n keys in the patterns guide:** `src/ui/patterns/guide-modal.ts:123` builds `bguide.filterL1`–`L3`, which do not exist (invisible to `i18n:check` because of the template literal). Add the keys via `i18n-tool` (EN/DE/SQ) or reuse existing tier labels; test that no `bguide.` key renders raw. | `open` |
| `#99` | `P2` | Program / Workspaces | **Program placeholder shows the wrong target version:** `src/workspaces/views/program-view.ts:23` hard-codes `v0.5`; read `targetVersion` from the workspace descriptor (`v0.6`). Test: the view renders the registry value. | `open` |
```

## 11. Real-Device Checklist

| # | Device / browser | Check | Expected |
| :--- | :--- | :--- | :--- |
| 1 | iPhone (Safari) | Tap the board select, the preset select, Device send and the Shield CLI | No page zoom (after #87) |
| 2 | iPhone + Android phone | Focus serial send, CLI, project name and the parts search with the keyboard open; close the keyboard with Android's back button; tap a suggestion of the CLI (since #97) | The field and the send button stay visible; the nav hides and comes back with the keyboard gone; the Shield drawing does not move; the keyboard stays open after the suggestion |
| 3 | iPhone with notch / Dynamic Island, landscape | Topbar, nav, toasts, sheets, settings, help; both landscape directions (since #97) | Nothing under the notch or the home indicator; the edge has the colour of the bars |
| 4 | iPhone / iPad | Long-press a module card, a wire, a catalog item, a button; tap a badge and a locked button | No text-selection callout; the action sheet opens for card and wire (since #95); button, badge and locked button show their text, the button is not pressed (since #97) |
| 5 | iPhone / iPad + Android | Pinch on the Hardware canvas and on Shield 2D | The canvas zooms, the page does not |
| 6 | iPad (Safari), portrait, landscape and Split View | Size-class changes; Magic Keyboard shortcuts; trackpad hover | Clean switching, shortcuts work |
| 7 | Android phone (Chrome ≥ 148) + USB-C OTG | K-Comp V2 (MCP2221 `0x04D8:0x00DD`): open the port, monitor, plotter, Build & Flash (STK500; press RESET on the board when asked, there is no WebHID reset) | Works, or fails with a clear message. After a successful upload, set `flashProfile.androidVerified` (rows 7 to 9) |
| 8 | Android (Chrome ≥ 148) | ESP32-S3 DevKitC-1: native USB `0x303A` (re-enumeration), CP2102N `0x10C4:0xEA60`, CH343 `0x1A86:0x55D3` | The port can be selected; log the flashing result per USB chip here. The date in `board.json` covers the whole board |
| 9 | Android (Chrome) | USBasp via WebUSB (TinyArcBuddy profile) | The device can be selected; log the flashing result. The date belongs into the TinyArcBuddy repository, `board.json` is synced from there |
| 10 | Android (Chrome) | Save a project (picker: create a new file, cancel); load a project | The file is saved; after a cancel, "Download instead" is offered (since #93) |
| 11 | Android + iPhone | Open a share link from a messenger, in the in-app browser and in Chrome/Safari | The project loads, or a toast says why not (since #93) |
| 12 | Android | A monitoring session over USB that is longer than the screen timeout, then the Demo Stream; switch to another app and back (since #94) | The screen stays on over USB, also after coming back; it turns off with the Demo Stream only |
| 13 | All | Print the lab sheet | Readable output |
| 14 | Android tablet | Rotate, and resize split screen across 600 and 1024 px | Layout and canvas refit |
| 15 | iPhone + Android phone | Shield editing at 360–430 px (since #96): select a part, move it with the nudge pad and the grip, change properties in the sheet, route a trace with the crosshair, hold a part, put down a second finger while dragging, open Check; open 3D and switch to another app and back | Every tool is reachable; positioning to the grid works without a mouse; the hold opens one action sheet, no browser menu on top; the drag stops and the part goes back; 3D is still there, or the 2D view with a hint |
| 16 | Android phone + iPhone | Device plotter with the Demo Stream (since #94): drag sideways, swipe up and down on the plot, tap, put down a second finger | Measures; scrolls the page; pins and removes the value cursor; the previous measurement comes back |
| 17 | Android phone + iPhone | Hardware canvas (since #95): tap a card, a pin and a wire, tap again; hold a card, a circuit part and a circuit wire; swipe over an unselected card; drag a selected one and put down a second finger; turn a new part with ↻ in the hint bar | The first tap selects and shows the info; the second tap or the hold opens one action sheet, no browser menu on top; the swipe pans; the drag stops and the card goes back; the part turns before it is placed |

### 11.1 Available test devices (2026-12-22)

| Device | Status | Checklist rows |
| :--- | :--- | :--- |
| Xiaomi Redmi Note 14, Chrome (Android) | Available. Chrome version not checked yet (Web Serial over USB needs ≥ 148, see `chrome://version`). No OTG adapter yet. | **Now:** 2, 5, 11, 15, 16 and 17 (Android parts), 10, 13; 14 approximately via split screen on the phone. **After an OTG adapter and Chrome ≥ 148:** 7, 8, 9, 12. |
| iPhone / iPad | Not available | 1, 3, 4, 6 and the iOS parts of 2, 5, 11, 15, 16 and 17 stay open. **Known gap:** WebKit behaviour (focus zoom, virtual keyboard, safe areas, long-press) relies on documentation only. Layout and controls were checked once on Playwright's WebKit (2026-12-23, §8.7), which is not iOS Safari. |
| Android tablet | Not available | 14 only approximately (split screen on the phone, audit at 768×1024) |

Notes for the Redmi:
- The CSS viewport width depends on the display-size setting (typically 390–412 px). Check `window.innerWidth` once to place the phone in the matrix.
- Open test links explicitly in Chrome. Xiaomi phones may ship another default browser, and links from messengers can open in an in-app browser.
- For hardware tests, a USB-C OTG adapter (USB-C to USB-A) lets you keep using the normal board cables. Android asks for permission the first time Chrome accesses a USB device.

## 12. Sources

1. Chrome 148 release notes (Web Serial on Android): <https://developer.chrome.com/release-notes/148?hl=en>
2. blink-dev PSA, Web Serial on Android: <https://groups.google.com/a/chromium.org/g/blink-dev/c/yGhvQ6mEmcY>
3. MDN browser-compat-data, `Serial`: <https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/Serial.json>
4. MDN browser-compat-data, `SerialPort` (incl. `setSignals`): <https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/SerialPort.json>
5. WebKit tracking prevention (APIs not implemented): <https://webkit.org/tracking-prevention/>
6. MDN browser-compat-data, `USB`: <https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/USB.json>
7. MDN browser-compat-data, `HID`: <https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/HID.json>
8. blink-dev Intent to Ship, File System Access on Android: <https://groups.google.com/a/chromium.org/g/blink-dev/c/x3IcFv2jY6c/m/LUOy9WHHBQAJ>
9. Chrome docs, File System Access API: <https://developer.chrome.com/docs/capabilities/web-apis/file-system-access>
10. `CompressionStream` with `deflate-raw`: <https://caniuse.com/mdn-api_compressionstream_compressionstream_deflate-raw> · <https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/CompressionStream.json>
11. caniuse, WebGL 2.0: <https://caniuse.com/webgl2>
12. Khronos WebGL wiki, Safari iOS: <https://wikis.khronos.org/webgl/Implementations/SafariiOS>
13. web.dev, COOP and COEP: <https://web.dev/articles/coop-coep>
14. Chrome blog, SharedArrayBuffer and cross-origin isolation: <https://developer.chrome.com/blog/enabling-shared-array-buffer>
15. caniuse, Web Share API: <https://caniuse.com/web-share>
16. caniuse, `navigator.share`: <https://caniuse.com/mdn-api_navigator_share>
17. MDN browser-compat-data, `WakeLock`: <https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/WakeLock.json>
18. Chrome blog, viewport resize behaviour (Chrome 108): <https://developer.chrome.com/blog/viewport-resize-behavior>
19. caniuse, `interactive-widget`: <https://caniuse.com/mdn-html_elements_meta_name_viewport_interactive-widget_resizes-content>
20. WebKit bug 259770 (`interactive-widget`): <https://bugs.webkit.org/show_bug.cgi?id=259770>
21. Apple, alternative browser engines in the EU: <https://developer.apple.com/support/alternative-browser-engines/>
22. MacRumors (2026-11-24), browser engines on iOS in the EU: <https://macrumors.com/2026/11/24/google-ios-eu-browser-rules>
23. MDN, viewport `<meta>` element: <https://developer.mozilla.org/en-US/docs/Web/HTML/Guides/Viewport_meta_element>
24. W3C, Understanding SC 2.5.8 Target Size (Minimum): <https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html>
