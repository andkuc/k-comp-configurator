# Architektur-Audit k-comp-configurator 2026 — State, Hotspots, Agent-Freundlichkeit, Tests

> **Stand:** 2026-12-18 · rein lesende Analyse (keine Codeänderungen) · Snapshot `k-comp-configurator@38a4d6c`
> **Fokus:** Langfristige Wartbarkeit für Menschen und Coding-Agents, innerhalb dieses Repos.
> **Siehe auch:** [`ARCH_AUDIT_CROSS_REPO.md`](./ARCH_AUDIT_CROSS_REPO.md) (Verträge und Sync zwischen k-comp-configurator, k-comp-next und TinyArcBuddy).

> **Nachtrag 2026-12-28:** Hebel 3 aus Abschnitt 5 ist mit `#54` C1 umgesetzt, die Regel `core ↛ store` gilt jetzt ohne Ausnahme. Das Projekt ändert sich nur noch über `src/store/project/` ([`ARCHITECTURE.md`](./ARCHITECTURE.md) §3.E). `src/core/persistence.ts` und `src/core/hardware/mutations.ts` gibt es nicht mehr; Verweise darauf im Text beschreiben den Stand von damals.
>
> **Nachtrag 2 vom 2026-12-28:** Auch Hebel 4 ist umgesetzt (`#54` C2). `state` enthält nur noch das Projekt. Was mehrere UI-Dateien teilen, steht einmal in `uiSessionStore`, alles andere gehört der Datei, die es braucht ([`ARCHITECTURE.md`](./ARCHITECTURE.md) §3.F). Statt vier Teiltypen in einem Objekt gibt es also gar kein gemeinsames Objekt mehr. `core/state` importieren noch 52 Laufzeitdateien statt 102.
>
> **Nachtrag 3 vom 2026-12-28:** Die Rechnungen bekommen das Projekt jetzt übergeben (`#54` C3a). `src/core/` liest `state` nicht mehr, bis auf `carrier-breadboard.ts`; `deriveWorkspace(design)` ist rein und liegt in `src/core/` ([`ARCHITECTURE.md`](./ARCHITECTURE.md) §3.G). Offen ist noch C3b: das Board nur aus dem Projekt und der Umzug von `state` in den Store.
>
> **Nachtrag 4 vom 2026-12-28:** Mit C3b ist `#54` abgeschlossen. Es gibt kein aktives Board mehr in `src/boards/`: Board und Carrier stehen nur im Projekt, und Rechnungen, Texte, Routing und Ansichten bekommen sie übergeben ([`ARCHITECTURE.md`](./ARCHITECTURE.md) §3.G). `state.ts` liegt jetzt in `src/store/`, 49 Laufzeitdateien importieren es. Die neue Regel `[HIDDEN-STATE]` verbietet Variablen auf Modulebene in `src/types/`, `src/boards/`, `src/catalog/` und `src/core/`. Die Links auf `state.ts` im Text zeigen auf den neuen Ort, die Beschreibung bleibt die von damals.

**Kernbefund:** Die eigentliche Wahrheitsquelle ist nicht `projectStore`, sondern das veränderliche globale Objekt `state` in [`src/core/state.ts`](../src/store/state.ts). `projectStore` leitet daraus nur ab. Fast alle Hotspots und die meisten „zu viele Stellen anfassen“-Probleme gehen darauf zurück.

---

## 1. State und Datenfluss: konkurrierende Wahrheitsquellen

| Wahrheitsquelle | Inhalt | Problem |
| :--- | :--- | :--- |
| **`state`** in [`src/core/state.ts:14`](../src/store/state.ts#L14) (Typ `WorkbenchState`, [`src/types/state.ts`](../src/types/state.ts), etwa 80 Felder) | Projektdaten (`active`, `onboard`, `codeBlocks`, `circuit`, `shield`), UI-Session (`theme`, `focusedId`, `pinFilter` …), Interaktionszustand (`dragComp`, `panning`, `touchPointers`), Undo-Stacks, DOM-Referenzen (`boardSvgEl: SVGGElement`), Caches (`svgCache`) | Wird von **102 Dateien** importiert und aus rund 30 Dateien direkt beschrieben (z. B. 36 Zuweisungen in `persistence.ts`, 17 in [`ui/workbench/events.ts`](../src/ui/workbench/events.ts), 16 in [`ui/app-events.ts`](../src/ui/app-events.ts)). DOM-Referenzen liegen damit in der „headless“ Core-Schicht. |
| **`uiSessionStore`** ([`src/store/ui-session.ts`](../src/store/ui-session.ts)) | `theme`, `focusedId`, `hoveredNet`, `hoveredHwId`, `sidebarCollapsed`, `inspectorCollapsed`, `pinLegendCollapsed`, `wiringSubTab`, `pinFilter`, `mobileView` | **Alle zehn Felder gibt es auch in `state`.** Der Abgleich passiert von Hand: Die UI schreibt beide, z. B. `uiSessionStore.patch({ theme: state.theme })` in [`chrome-prefs.ts:34`](../src/ui/chrome-prefs.ts#L34). Es gibt 54 direkte Schreibzugriffe auf diese Felder in `state`, aber nur 12 `patch`-Aufrufe. |
| **`nodeGraphStore`** ([`src/store/nodes.ts`](../src/store/nodes.ts)) | Sekundäre Knoten und Links | Der **aktive Knoten liegt in `state`**, die übrigen in `nodeGraphStore`. Zusammengeführt wird erst beim Speichern über `mergeActiveNodeIntoList` (`persistence.ts:129`). Ein Knotenwechsel ohne Speichern verliert dadurch leicht Daten. |
| **`ShieldSessionStore.doc`** ([`shield/session-store.ts:98`](../src/workspaces/views/shield/session-store.ts#L98)) vs. `state.shield` | Shield-Dokument | Zwei Kopien, die von Hand zurückgeschrieben werden ([`session-store.ts:188`](../src/workspaces/views/shield/session-store.ts#L188), [`:514`](../src/workspaces/views/shield/session-store.ts#L514)). |
| **`activeWorkspaceId`** in [`shell.ts:23`](../src/workspaces/shell.ts#L23) vs. `uiSessionStore.activeWorkspace` | Aktiver Workspace | Doppelt geführt; an drei Stellen werden beide gesetzt. |

**Der Datenfluss ist implizit:**

- Mutationen schreiben in `state` und müssen danach von Hand `appBus.emit('workspace:recompute')` auslösen. Dafür gibt es **37 Aufrufstellen** (13 davon in `mutations.ts`). Vergisst man einen, sind die abgeleiteten Daten veraltet, und kein Test bemerkt das.
- `deriveWorkspace()` ([`src/store/derived.ts`](../src/store/derived.ts)) ruft `computeDipStates()`, `computeSramBreakdown()` usw. **ohne Argumente** auf ([`resources.ts:15`](../src/core/hardware/resources.ts#L15)). Die Abhängigkeit vom globalen `state` steht also nicht in der Signatur.
- In der Schichtung importieren sich Core und Store gegenseitig: `store/derived.ts` → `core/state`, aber `core/persistence.ts`, `core/hardware/mutations.ts` und `core/code-blocks.ts` → `store`. Das ist erlaubt, weil `FORBIDDEN_LAYER_DEPS.core` `store` nicht enthält ([`check-boundaries.mjs:36`](../scripts/check-boundaries.mjs#L36)). Zyklen auf Dateiebene gibt es nicht, aber die Schichtung zeigt in beide Richtungen.

---

## 2. Modulgrenzen und Hotspots

**Wo sich der Code wirklich am häufigsten ändert** (Git-Historie, 54 Commits):

| Datei | Commits | Warum sie ein Magnet ist |
| :--- | :---: | :--- |
| [`src/__tests__/architecture.test.ts`](../src/__tests__/architecture.test.ts) (1241 LOC) | **25 / 54** | Sammelbecken für UI-Regressionen, CSS-Regex und Prüfungen, die `check-boundaries` schon macht. Siehe Abschnitt 4. |
| [`src/main.ts`](../src/main.ts) | 17 | 50 Imports und Bus-Verdrahtung beim Start; jede neue Funktion wird hier eingehängt. |
| i18n `en/de/sq.ts` | etwa 42 Commits (127 Datei-Änderungen) | Fast jeder Commit berührt drei Dateien mit je 120 KB. Mit `i18n-tool` ist das beherrschbar, aber Diffs und Merge-Konflikte bleiben groß. |
| [`src/core/state.ts`](../src/store/state.ts) + [`src/types/state.ts`](../src/types/state.ts) | 14 + 12 | Jedes neue UI-Flag landet im globalen Objekt. |
| [`src/core/codegen.ts`](../src/core/codegen.ts), [`src/ui/api-browser.ts`](../src/ui/api-browser.ts), `src/core/persistence.ts`, [`src/store/bus.ts`](../src/store/bus.ts) | 12 / 11 / 10 / 9 | `bus.ts`: Jedes neue Event erfordert eine Änderung an der zentralen `AppEventMap`. |

**Die [LOC-SOFT]-Dateien (17) zerfallen in drei Gruppen:**

- **Shield-Workspace (6 Dateien, 34 Dateien in einem flachen Ordner):** `session-store.ts` (531), `index.ts` (529), `session-actions.ts`, `overlay-renderer.ts`, `interaction.ts`, `core/circuit/shield-sync.ts` (544). `ShieldSessionStore` ist ein „God-Store“ mit etwa 60 Feldern (Dokument, Auswahl, Viewport, Werkzeug-Einstellungen, Anzeige-Flags, Entwürfe).
  → Aufteilen in `ShieldDocModel` (Daten plus Commands), `ShieldSelection`, `ShieldViewPrefs` (sinnvoll in `settingsStore` oder `localStorage`) und `ShieldToolState`. Das geht einzeln und ohne Änderung des Verhaltens.
- **Gerätedienste:** `stk500v1-flasher.ts` (534), `device-compile-panel.ts` (531), `device-view.ts` (465) sowie die festgeschriebenen Dateien `device-session.ts` (643) und `compiler-http.ts` (592). Fachlich sind sie gut geschnitten; Aufteilen lohnt nur entlang echter Nähte (z. B. Protokoll-Framing gegenüber Session-Ablauf).
- **UI-Monolithen:** `component-cards.ts` (856), `api-browser.ts` (734), `charter.ts` (610), `ui/modals/settings.ts` (536), `labsheet.ts` (532). Diese Dateien rendern HTML und behandeln gleichzeitig Events auf dem globalen `state`. Nachhaltig wird das erst, wenn für sie ein reines `view-model.ts` (testbar, headless) vom DOM-Renderer getrennt wird.

**Ein Strukturdetail mit großer Wirkung:** Einen neuen Workspace hinzuzufügen erfordert heute Änderungen an vier Stellen in [`shell.ts`](../src/workspaces/shell.ts):

- die Zuordnung zu Feature-Flags zweimal (Z. 75–89 und 132–137),
- `getOrCreateBuiltinModule` mit einem fest verdrahteten Ternary,
- `ensureBuiltinLazyLoaders`,

dazu den Eintrag in [`registry.ts`](../src/workspaces/registry.ts). Mit `featureKey` und `load()` direkt im `WorkspaceDescriptor` wäre es eine einzige Stelle.

---

## 3. Agent-Freundlichkeit: zu viel Kontext, zu viele Stellen

1. **„Ein UI-Feature hinzufügen“** berührt heute typischerweise sechs Stellen: `types/state.ts` + `core/state.ts` (Feld), Komponente, `store/bus.ts` (Event), `main.ts` oder `app-events.ts` (Verdrahtung), i18n und `architecture.test.ts`. Ein Agent muss dafür das globale `state` (80 Felder) und den Bus vollständig verstehen.
2. **Seiteneffekte von `state` sind über grep nicht zu finden:** Bei 102 importierenden Dateien kann ein Agent nicht abschätzen, wer ein Feld liest. Explizite Parameter, z. B. `computeSram(snapshot)`, würden die Abhängigkeit lokal sichtbar machen.
3. **Regeln stehen doppelt:** SPDX, verbotene Globals, DOM-Freiheit und Schichtgrenzen werden sowohl in [`check-boundaries.mjs`](../scripts/check-boundaries.mjs) als auch in [`architecture.test.ts:245–560`](../src/__tests__/architecture.test.ts#L245) geprüft, dort mit **91 fest eingetragenen Dateipfaden**. Jede neue Datei kann einen Test-Edit erfordern.
4. **Veraltete Doku** (siehe [`ARCH_AUDIT_CROSS_REPO.md`](./ARCH_AUDIT_CROSS_REPO.md), Abschnitt 3.6) schickt Agents auf `pinmap.ts` und `public/assets`.

**Kleine CI-Regeln, die das dauerhaft lösen** (alle als Ratchet, also nur schrumpfen dürfend, im Stil der vorhandenen `MAX_LINES_BASELINE`):

| Regel | Umsetzung in `check-boundaries.mjs` |
| :--- | :--- |
| `[STATE-RATCHET]` | Dateien, die `core/state` importieren, zählen (heute 102); Baseline-Liste, nur Abbau erlaubt. Ganz verboten für neue Dateien in `core/codegen/**`, `services/**` und `catalog/**`. Das ersetzt die Pfadliste in [`architecture.test.ts:546`](../src/__tests__/architecture.test.ts#L546). |
| `[LAYER] core ↛ store` | `store` zu `FORBIDDEN_LAYER_DEPS.core` hinzufügen, mit einer Ausnahmeliste für die drei heutigen Dateien (`persistence`, `mutations`, `code-blocks`). |
| `[HEADLESS+]` | Die DOM-Prüfung um `window.`, `localStorage` und `HTML*Element`/`SVG*Element` erweitern (heute nur `document.`). Ausnahmen per Baseline, z. B. `settings.ts` für `localStorage` und `types/state.ts` für `SVGGElement`. |
| `[BOARD-LITERAL]` | Vorkommen von `family === '`, `'kcomp-v2'`, `'esp32s3'` und `onboard_[a-z]+` außerhalb von `src/boards/` zählen, mit Baseline. Das verbindet sich mit Empfehlung #7 aus dem Cross-Repo-Audit. |
| `[TEST-PATHS]` | Warnung, wenn Tests mehr als N literale `'src/…'`-Pfade enthalten. Das zwingt dazu, regelbasiert zu prüfen statt mit Listen. |
| LOC-Baselines | Die Ratchet-Werte sind veraltet: 871 → 856, 735 → 734, 648 → 643, 612 → 610, 595 → 592. Nachziehen, sonst kann der Code ohne Warnung wieder wachsen. |

---

## 4. Test- und Build-Strategie

**Zu fragil (Tests auf DOM, Strings und Quelltext):**

- [`architecture.test.ts`](../src/__tests__/architecture.test.ts) prüft CSS per Regex, z. B. `/\.cat-thumb-stage\s*\{[\s\S]*?height:\s*clamp…/` (Z. 788), `html[data-theme="light"] .ob-pill…` (Z. 835) und `@media print …0.92` (Z. 686). Außerdem `index.html` als Text, Board-SVG-Inhalte und `innerHTML`-Fragmente (113 Treffer für `innerHTML`/`querySelector`). Jede reine Stiländerung bricht Tests, die keine echte Invariante absichern.
- Insgesamt gibt es viele `toContain` auf generiertem Code: [`micropython-codegen.test.ts`](../src/__tests__/micropython-codegen.test.ts) (53), [`patterns-contract.test.ts`](../src/__tests__/patterns-contract.test.ts) (46). Robuster wären hier **Golden-Files pro Board und Preset** (wie es [`shield-export-golden.test.ts`](../src/__tests__/shield-export-golden.test.ts) schon vormacht), gepflegt mit `vitest -u`.

**Zu wenig getestet (Verträge und Invarianten):**

- **Persistenz-Roundtrip als Eigenschaft:** Für jedes Board und jedes Preset sollte gelten `load(save(x)) ≡ x`, auch mit mehreren Knoten und Wechsel des aktiven Knotens. Heute ist das nur punktuell abgedeckt (ein Roundtrip-Test in `architecture.test.ts:415`).
- **Recompute-Invariante:** Nach jeder öffentlichen Mutation muss `getDerived()` gleich `deriveWorkspace()` sein. Damit fielen vergessene `emit`-Aufrufe sofort auf.
- **Board-Matrix:** Nur drei Testdateien laufen über alle Boards (`board-mechanical`, `driver-pack-contract`, `integrity`). Codegen, Selbsttest und Pin-Allocator werden nur für `kcomp-v2`/`esp32` explizit geprüft, ein neues Board bekommt also keine Tests automatisch.
- **Sync-Locks:** siehe [`ARCH_AUDIT_CROSS_REPO.md`](./ARCH_AUDIT_CROSS_REPO.md), Befund 1A.

**Lücken in der CI** ([`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml)):

> **Status (2026-12-18): die ersten beiden Punkte sind behoben** (BACKLOG `#52` Teil 3). [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) führt bei jedem Pull Request `npm run check` (also auch `test:backend` und `test:scripts`) sowie `boards:sync-server --check`, `l10n:stale --strict` und `i18n:check` aus. `deploy.yml` ruft denselben Workflow vor dem Deploy auf, `compile-server.yml` ist entfallen. Die nie lauffähige Playwright-Suite (`e2e/`, `playwright.config.ts`) wurde gelöscht (BACKLOG `#59`). Alle Actions laufen auf Node 24 (`checkout@v7`, `setup-node@v7`, `upload-pages-artifact@v5`, `deploy-pages@v5`).

- Sie läuft **nur bei Push auf `main`**, nicht bei Pull Requests. Der Maker-Checker-Workflow aus `CLAUDE.md` (Feature-Branches) ist damit nicht abgesichert.
- Sie führt `check:arch`, `npm test` und `build` aus, aber **nicht** `test:scripts` (darin u. a. die Board-Sync-Prüfung), `l10n:stale --strict` und `boards:sync-server --check`. `test:backend` läuft nur bei Pfad-Treffern in `compile-server.yml`.
- `e2e/smoke.spec.ts` (inzwischen gelöscht, `#59`) war eine Playwright-Suite, aber Playwright ist weder Abhängigkeit noch npm-Skript noch CI-Schritt. Sie läuft also nirgends. Eine Abhängigkeit hinzuzufügen braucht laut `AGENTS.md` die Freigabe des Maintainers.

---

## 5. Top-5-Hebel (80/20, kleine Schritte ohne Risiko, in dieser Reihenfolge)

| # | Schritt | Aufwand | Risiko |
| :---: | :--- | :---: | :--- |
| 1 | **CI auf `npm run check` vereinheitlichen:** `deploy.yml` bekommt einen `pull_request`-Trigger und führt `npm run check` (inkl. `test:scripts`, `test:backend`), `boards:sync-server --check` und `l10n:stale --strict` aus. Dazu die LOC-Baselines nachziehen. | S | Kein Laufzeitrisiko. |
| 2 | **`architecture.test.ts` entschlacken:** Doppelte Regelprüfungen (SPDX, Globals, DOM, Schichten, Pfadlisten) in `check-boundaries` zusammenführen und dort als Regeln statt Listen umsetzen (`[STATE-RATCHET]`, `core ↛ store`, `[HEADLESS+]`). Die UI-Regressionstests in fachliche Dateien verschieben (`ui-catalog.test.ts`, `ui-onboard.test.ts`, `settings-presets.test.ts`). CSS-Regex-Tests entfernen oder durch einen einzigen Token-Vertrag ersetzen. | S–M | Nur Testcode. |
| 3 | *(erledigt 2026-12-28)* **Ein Einstiegspunkt für Mutationen:** `projectStore.commit(label, mutator)` kapselt Undo-Snapshot, die Änderung an `state` und den Recompute. Zuerst die 13 Aufrufstellen in `mutations.ts` umstellen, die übrigen 24 schrittweise. Dazu der Invarianten-Test aus Abschnitt 4. | M (inkrementell) | Gering: Pro Aufrufstelle wird ein Muster durch ein gleichwertiges ersetzt. |
| 4 | *(erledigt 2026-12-28)* **`WorkbenchState` nach Zuständigkeit aufteilen**, zuerst nur auf Typebene: `DocumentState & UiSessionState & InteractionState & RuntimeCaches`. Dann die zehn UI-Felder, die auch in `uiSessionStore` stehen, einzeln dorthin verschieben (`state.theme` → nur noch `uiSessionStore`). `boardSvgEl`/`svgCache` aus `core` in ein UI-Modul verlagern. Der Ratchet aus Schritt 2 sorgt dafür, dass die Zahl nur sinkt. | M (pro Feld klein) | Gering, weil `tsc` jede vergessene Stelle findet. |
| 5 | **Explizite Eingaben für den abgeleiteten Zustand:** `deriveWorkspace(snapshot)` und `computeDipStates(board, snapshot)` usw. bekommen den Snapshot als Parameter statt ihn global zu lesen. Danach `WorkspaceDescriptor` um `featureKey` und `load()` erweitern, damit `shell.ts` keine Sonderfälle mehr enthält. | M | Gering; die Core-Funktionen werden dadurch rein und lassen sich über alle Boards testen. |

**Bewusst nicht vorgeschlagen:** ein Wechsel auf ein Store-Framework oder auf Reactive Signals, ein Neuschreiben der Shield-Workspace und ein Aufteilen der i18n-Dateien pro Feature. Die vorhandene Infrastruktur (typisierter `appBus`, `WorkspaceModule`-Lebenszyklus, `check-boundaries` mit Ratchets, `i18n-tool`) ist die richtige Basis; es fehlt nur die Konsequenz beim globalen `state`.
