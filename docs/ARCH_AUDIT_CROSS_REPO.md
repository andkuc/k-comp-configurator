# Cross-Repo-Architektur-Audit — k-comp-configurator · k-comp-next · TinyArcBuddy

> **Stand:** 2026-12-18 · rein lesende Analyse (keine Codeänderungen)
> **Snapshots:** `k-comp-configurator@38a4d6c` · `k-comp-next@14e82a2` · `TinyArcBuddy@270af84`
> **Ziel:** Langfristig saubere Systemarchitektur mit minimalem Wartungsaufwand für Menschen und LLM-Coding-Agents. Neue Boards, Module und Treiber sollen möglichst ohne Änderungen am Core auskommen („zero-core-edit“).
> **Pfadkonvention:** Pfade ohne Präfix beziehen sich auf dieses Repo. Pfade in den Schwester-Repos tragen das Präfix `k-comp-next:` bzw. `TinyArcBuddy:`.

**Die zwei dringendsten Befunde** (der nächste Sync oder Compile macht sie sichtbar):

- **Lokale Änderungen an einer synchronisierten Datei:** Die TinyArcBuddy-`board.json` im Configurator wurde von Hand erweitert. Der nächste `npm run sync` hätte diese Felder ohne Warnung überschrieben. *(Datenabweichung am 2026-12-18 behoben, siehe 1A; das Test-Gate ist seit 2026-12-18 aktiv.)*
- **Zwei verschiedene Versionen für dasselbe Upstream-Repo:** Das Driver-Pack ist auf `rc5` gepinnt, das Board-Paket im Docker-Compiler auf `rc4`.

---

## 1. Vertrags- und Sync-Grenzen

### A. Lokale Änderungen an synchronisierten Dateien werden nicht erkannt (höchstes Risiko)

> **Status (2026-12-18): Datenabweichung behoben, Test-Gate aktiv** (Empfehlung #1). Der Block „Sync Lock Gate“ in `src/__tests__/integrity.test.ts` prüft jetzt jede `src/boards/*/sync.lock` und jedes `src/catalog/packs/*/pack-lock.json` (Bytes und SHA-256). Außerdem verlangt er für jede aktive Quelle in `sync-sources.json` ein Lock. Das Zeilenende-Risiko bei frischen Windows-Clones ist mit `.gitattributes` (`eol=lf`) behoben (BACKLOG `#56`). Die Felder stehen jetzt upstream in `TinyArcBuddy@0693112`, `sync-sources.json` zeigt auf `0693112`, und `sync.lock` passt wieder zu allen Dateien.

- [`src/boards/tinyarcbuddy/board.json`](../src/boards/tinyarcbuddy/board.json) enthielt Felder, die im Upstream-Stand `TinyArcBuddy@fbff984` fehlten: `mechanical.pcbThicknessMm`, `mechanical.supportsShield`, `mechanical.mountingHoles[].keepOutDiamMm` und `mechanical.enclosureFeatures`.
- *Korrektur gegenüber der ersten Fassung:* `flashProfile.webUsbProgrammer` und `flashProfile.fuses` waren upstream bereits in `fbff984` vorhanden. Sie schienen nur deshalb zu fehlen, weil die lokale TinyArcBuddy-Arbeitskopie (`270af84`) hinter `origin/main` zurücklag. Auch die Aussage „TinyArcBuddy ist schon weiter als der Sync-Ref“ war aus demselben Grund falsch: `fbff984` war neuer als die lokale Kopie.
- Der SHA-256-Wert in [`src/boards/tinyarcbuddy/sync.lock`](../src/boards/tinyarcbuddy/sync.lock) passte deshalb nicht zur Datei (Lock: `eeb674…`, tatsächlich: `e92bf1…`).
- Kein Test hat das bemerkt. Der Integritätstest in [`src/__tests__/integrity.test.ts:426`](../src/__tests__/integrity.test.ts#L426) prüft Lock-Hashes **nur** für das Pack `kcomp-avr-v2`. Weder die `sync.lock` der Boards noch das Pack `tinyarcbuddy-avr-v1` werden geprüft.
- **Lehre für Analysen über mehrere Repos:** Vor jedem Vergleich `git fetch` in den Schwester-Repos ausführen und gegen `origin/main` (oder den gepinnten Ref) vergleichen, nicht gegen die lokale Arbeitskopie.

### B. Ein Upstream-Repo, mehrere Versions-Pins, die auseinanderlaufen

> **Status (2026-12-18): K-Comp-Pins angeglichen** (BACKLOG `#52` Teil 2a). `kcomp-v2/board.json` und `server/compile-service/boards.json` stehen jetzt auf `rc5`. Ein Probe-Sync hat bestätigt, dass das Pack im Repo byte-identisch zum `rc5`-Release ist. Der Test „Upstream Version-Pin Consistency“ in `src/__tests__/integrity.test.ts` erzwingt einen Ref pro Upstream-Repo: in `sync-sources.json`, in den Lock-Stempeln und in jeder `packageIndexUrl`, die auf ein synchronisiertes Repo zeigt. Der TinyArcBuddy-Pin ist ebenfalls behoben (`#57`). Die `packageIndexUrl` zeigt upstream (`TinyArcBuddy@9f9929a`) auf das Release-Asset `v1.0.2`, und `build_driver_pack.py` prüft diese Kopplung bei jedem Push. Der Sonderfall für `kcomp:avr` in `install-toolchains.mjs` ist ebenfalls entfernt (`#08`, Vorbereitung): Das Image installiert genau die Pins aus `boards.json`, ohne `KCOMP_INDEX_URL`/`KCOMP_AVR_VERSION`-Override. Nebenbefund: `pack-core.json` aus `k-comp-next@v2.0.0-rc5` trug den Stempel `sourceRef: 5be5665` (den `rc4`-Commit), siehe E. *(Behoben 2026-12-18, `#58`: Erzeuger und Configurator stehen auf `v2.0.0-rc7`, der Stempel lautet jetzt `v2.0.0-rc7`.)*

- [`sync-sources.json`](../sync-sources.json) pinnte das Pack auf `v2.0.0-rc5` (heute `v2.0.0-rc7`).
- [`src/boards/kcomp-v2/board.json:683`](../src/boards/kcomp-v2/board.json#L683) pinnt `coreVersion` und `packageIndexUrl` auf `rc4`. Diesen Wert übernimmt der Docker-Compiler. Die Header, gegen die generiert wird, und die Header, gegen die kompiliert wird, können sich also unterscheiden.
- `rc4` ist zusätzlich fest eingetragen in [`server/compile-service/server.test.mjs:225`](../server/compile-service/server.test.mjs#L225) und in BACKLOG `#08` (`KCOMP_INDEX_URL`).
- `server/compile-service/install-toolchains.mjs` enthielt einen Sonderfall nur für `kcomp:avr` (`KCOMP_INDEX_URL`/`KCOMP_AVR_VERSION`, entfernt in `#08`).
- TinyArcBuddy hat dasselbe Muster: `compile.coreVersion: 1.0.2`, aber die `packageIndexUrl` zeigt auf `…/main/…`, also auf keinen festen Stand.

### C. Zwei Sync-Wege für dieselbe Aufgabe

> **Status (2026-12-18): behoben** (BACKLOG `#52` Teil 2b). `scripts/sync-manifest.mjs` ist entfernt. `npm run pack:sync` ist nur noch eine Abkürzung für `npm run sync -- --source kcomp-avr-v2`, ohne Fallback auf `main`. `--ref` verlangt `--source` und warnt bei Abweichung von `sync-sources.json`. Ein echter `pack:sync`-Lauf reproduziert den committeten Pack-Stand byte-genau. `AGENTS.md` §4, `ARCHITECTURE.md` und die Howto-Anleitung sind angepasst. Die Workflow-Zusammenfassung in `k-comp-next:prerelease.yml` funktioniert über die Abkürzung weiter.

- `scripts/sync-manifest.mjs` (`pack:sync`, seit `#52` Teil 2b entfernt) und [`scripts/sync-sources.mjs`](../scripts/sync-sources.mjs) (`sync`) enthalten fast denselben Code (fetch, Validierung, Lock-Erzeugung).
- `pack:sync` nimmt ohne Angabe standardmäßig `ref=main`, also ungepinnt, und ignoriert `sync-sources.json`.
- Trotzdem nennen [`AGENTS.md`](../AGENTS.md) §4, [`ARCHITECTURE.md`](./ARCHITECTURE.md) und die Job-Zusammenfassung in `k-comp-next:.github/workflows/prerelease.yml` weiterhin `pack:sync` als Standardweg.

### D. Uneinheitliche Verträge und Kopien der Schemas

- **K-Comp V2 wird anders behandelt als TinyArcBuddy:** TinyArcBuddy exportiert ein `configurator/`-Bundle. K-Comp V2 dagegen ist lokal im Configurator gepflegt ([`src/boards/kcomp-v2/board.json`](../src/boards/kcomp-v2/board.json)), obwohl Hardware, `boards.txt` und Onboard-Treiber in k-comp-next liegen. Die Onboard-IDs (`onboard_select`, `onboard_oled`, `oled_grid` …) stehen in `k-comp-next:avr/libraries/*/kcomp.meta.json` (`componentIds`) und im Configurator in `board.json`. Das ist eine implizite Kopplung über String-IDs.
- **Schemas als Kopien:** Die drei Driver-Pack-Schemas (`kcomp-driver-pack-v3`, `-l10n-v3`, `kcomp-meta-v3`) liegen byte-identisch in `k-comp-next:schemas/` und in [`docs/schemas/`](./schemas/). Es gibt keinen Check, der Abweichungen erkennt. `board-v1.schema.json` existiert nur im Configurator.
- **Keine Schema-Validierung in TinyArcBuddy:** `TinyArcBuddy:scripts/build_driver_pack.py` (ab Zeile 1053) prüft für `configurator/board.json` nur den String `schema: kcomp-board/1`, nicht das Schema selbst. Auch `assertValidBoardBundle` in [`scripts/sync-sources.mjs`](../scripts/sync-sources.mjs) prüft nur oberflächlich (`id`, `author`, `license`, `mcu.id`).
- **Uneinheitliche Code-Profile:** k-comp-next liefert `codeProfileId: "kcomp-avr"` (`k-comp-next:tools/generate_manifest.py`, `DEFAULT_CODE_PROFILE_ID`), TinyArcBuddy liefert `"board-driver-cpp"`. Der Configurator überbrückt das mit einem Alias in [`src/catalog/driver-pack-registry.ts:152`](../src/catalog/driver-pack-registry.ts#L152) und [`src/catalog/driver-pack-validator.ts:18`](../src/catalog/driver-pack-validator.ts#L18). Das widerspricht der Regel „keine Legacy-Shims vor 1.0“.

### E. Tote oder widersprüchliche Artefakte

- **Ungenutzte Brücken-Datei:** `TinyArcBuddy:board-package/kcomp-board-profile.json` (`tinyarcbuddy-kcomp-bridge/1`) wird nirgends referenziert und widerspricht `board.json`: `protocol: usbasp-isp` statt `external-programmer`, Fuses als Hex-Strings statt als Zahlen.
- **Retiriertes Manifest wird weiter erzeugt:** `k-comp-next:kcomp-manifest.json` (56 KB) wird noch erzeugt und veröffentlicht, obwohl es laut [`ARCHITECTURE_TARGET.md`](./archive/ARCHITECTURE_TARGET.md) §7 (`#44`) retiriert ist. Die README von k-comp-next nennt es noch als Vertrag für den Configurator und behauptet, `dist/` sei git-ignored. Tatsächlich ist `dist/` eingecheckt.
- **Doppelte Release-Pfade in k-comp-next:** Der Job `release` in `ci.yml` (bei Tag-Push) und `prerelease.yml` (`workflow_dispatch`) teilen sich etwa 80 % der Schritte. Bei einem manuell gepushten Tag würde `ci.yml` die eingecheckten Packs ohne Release-Stempel (`sourceRef`) veröffentlichen. *(Stempel behoben 2026-12-18, `#58`: `k-comp-next` PR #1 stempelt Tag-Builds in beiden Workflows mit dem Tag, das eingecheckte `dist/` trägt `unreleased`. Die doppelten Schritte bestehen weiter.)*
- **Drei Listen verbotener Begriffe mit unterschiedlichem Inhalt:** `FORBIDDEN_TERM_RE` in [`scripts/sync-sources.mjs`](../scripts/sync-sources.mjs), `k-comp-next:tools/hygiene.py` und `TinyArcBuddy:scripts/build_driver_pack.py`. Die TinyArcBuddy-Variante enthält die Schulnamen selbst als Klartext-Regex.

---

## 2. Skalierungstest: Board #4 (RP2040 / ESP32-C6) und Treiber #50

Gut gelöst ist bereits: Boards, Packs und Module werden über Vite-Globs automatisch gefunden, und Docker braucht dank `boards:sync-server` und `install-toolchains.mjs` keine Änderung.

**Diese Stellen erfordern heute trotzdem Änderungen am Core:**

| Stelle | Problem bei RP2040 / C6 |
| :--- | :--- |
| [`docs/schemas/board-v1.schema.json:438`](./schemas/board-v1.schema.json#L438): `flashProfile.protocol` ist ein geschlossenes `enum` | RP2040 braucht UF2 / Mass-Storage. Das erfordert eine Schema-Änderung und einen neuen Flasher (als Plugin in Ordnung, aber das Enum ist geschlossen). |
| [`src/services/web-serial-transport.ts:284`](../src/services/web-serial-transport.ts#L284): `mcu === 'esp32s3'` | Beim C6 fehlt die Behandlung für natives USB. |
| [`src/core/selftest.ts:319`](../src/core/selftest.ts#L319), [`:398`](../src/core/selftest.ts#L398): `startsWith('esp32')` | C6 klappt zufällig. RP2040 bekommt keinen Pin-Mux für I²C. |
| 10 Dateien mit `mcu.family === 'avr'` (z. B. [`pin-allocator.ts:352`](../src/core/hardware/pin-allocator.ts#L352), [`code-profiles.ts:96`](../src/core/code-profiles.ts#L96), [`cpp-emitter.ts:123`](../src/core/codegen/cpp-emitter.ts#L123), [`signal-safety.ts:190`](../src/core/codegen/patterns/cpp/signal-safety.ts#L190), [`active-modules-panel.ts:48`](../src/ui/inspector/active-modules-panel.ts#L48)) | Fähigkeiten werden aus dem MCU-Familiennamen abgeleitet statt deklariert. |
| 15 Dateien mit `onboard_*`-ID-Literalen (z. B. [`defs-hw-context.ts`](../src/core/patterns/defs-hw-context.ts), [`micropython-emitter.ts`](../src/core/codegen/micropython-emitter.ts), [`driver-resources.ts:154`](../src/core/hardware/rules/driver-resources.ts#L154), [`simulator-transport.ts`](../src/services/simulator-transport.ts)) | Ein neues Board mit Onboard-LED oder -OLED muss genau diese IDs verwenden. |
| [`src/catalog/driver-pack-validator.ts:15`](../src/catalog/driver-pack-validator.ts#L15): `VALID_CODE_PROFILES` | Die Menge ist geschlossen. |
| [`src/services/flash/usbasp-protocol.ts:57`](../src/services/flash/usbasp-protocol.ts#L57), [`src/services/simulator-transport.ts:249`](../src/services/simulator-transport.ts#L249) | MCU-Whitelist bzw. Fallback auf `kcomp-v2`. |
| UI-i18n: `onboard.wirelessTitle` („HC-05 / ESP-01 via S1-7,8“), `onboard.wirelessBlocked` („D6/D7“) | Texte, die nur für K-Comp V2 gelten, liegen im globalen `src/i18n/en.ts`. |
| `KCOMP_AVR_V2_PACK` als Fallback im UI ([`api-browser.ts:47`](../src/ui/api-browser.ts#L47), [`onboard-info.ts:117`](../src/ui/modals/onboard-info.ts#L117)) | Ein bestimmtes Pack ist im UI fest verdrahtet. |
| **k-comp-next:** jede `kcomp.meta.json` enthält `targets`, `compatByMcu` und `fixedPinByMcu: { atmega328p: "A4" }` | Für eine neue MCU müssen etwa 40 Meta-Dateien angefasst werden, sonst erscheinen alle Treiber als „unsupported“. `fixedPinByMcu` ist überflüssig, weil `requiredCapabilities: ["i2c_sda"]` dasselbe schon aus dem Board ableiten kann. |
| `PREFERRED_ORDER` doppelt ([`src/boards/index.ts:32`](../src/boards/index.ts#L32), [`scripts/sync-server-boards.mjs:9`](../scripts/sync-server-boards.mjs#L9)) | Kosmetisch, aber eine Kopie. |

**Ein neuer Treiber oder ein neues Modul berührt heute zwei Repos und neun Prosa-Stellen:**

- **k-comp-next:** Bibliothek, `kcomp.meta.json` (mit eigenem `i18n.{en,de,sq}`), `docs/modules/<slug>/{en,de,sq}.md` (jeweils etwa 137 Zeilen), Beispiel und optional DOCX/PDF.
- **Configurator:** `catalog/modules/<id>/{module.json, module.svg, guide.{en,de,sq}.md}`, danach Sync.
- **Gemeinsamer Schlüssel ist `componentIds` (String).** Die Konsistenz prüft nur der Configurator, und auch dort nur nachträglich (`pack:inspect --diff-catalog`). k-comp-next prüft sie nicht.
- **Uneinheitliche ID-Schreibweise:** k-comp-next nutzt `snake_case` (`button_select`, `oled_grid`, `ir_receiver_21_button`), der Catalog `kebab-case` (`hc-sr04`, `led-single`).
- Bestandsaufnahme: 16 Catalog-Module haben keinen Treiber (z. B. `hc05`, `hc12`, `tft-gc9a01`); 9 `componentIds` aus k-comp-next sind Onboard-IDs ohne Catalog-Eintrag; `kcomp_button` hat keine `kcomp.meta.json`.

---

## 3. Dokumentations- und Lokalisierungs-Pipeline (EN/DE/SQ)

1. **Moduldoku wird doppelt geschrieben und übersetzt.**
   - Ideen, Hardware-Pitfalls, Summary und Prinzip stehen sowohl in `k-comp-next:docs/modules/<slug>/{en,de,sq}.md` als auch in [`catalog/modules/<id>/guide.*.md`](../catalog/modules/bmp280/guide.en.md), mit leicht unterschiedlichem Wortlaut.
   - Dazu kommen 39 DOCX/PDF-Paare in `k-comp-next:docs/` als dritte Generation.
2. **k-comp-next erkennt veraltete Übersetzungen nicht.** `docs/modules/*/de.md` haben keinen `sourceHash` (0 von 39). `validate_pack.py` prüft nur Vollständigkeit und Aktualität gegenüber den Headern. Wird EN geändert, fällt veraltetes DE/SQ nicht auf. Der Configurator hat dafür ein vorbildliches Werkzeug ([`scripts/l10n-stale.mjs`](../scripts/l10n-stale.mjs): 0 von 100 veraltet).
3. **Board-l10n hat ebenfalls keinen `sourceHash`.** Das betrifft `src/boards/*/l10n.{de,sq}.json` (0 von 3). Ändert sich EN in `board.json`, merkt man nicht, dass DE/SQ veraltet sind.
4. **Der „board-agnostische“ Catalog ist nicht board-agnostisch.** 35 von 50 `guide.en.md` enthalten Text speziell für K-Comp, z. B. „K-Comp I²C header (H1–H3)“ (8×). Jedes neue Board erbt diesen falschen Text in drei Sprachen.
5. **TinyArcBuddy hat Übersetzungen als Python-Literale.** `TinyArcBuddy:scripts/build_driver_pack.py` (`build_l10n`, ab Zeile 649; 1165 LOC, Treiber fest im Code). Dafür gibt es weder `sourceHash` noch Markdown, und es folgt einem anderen Muster als k-comp-next (Meta-Datei plus Markdown neben der Bibliothek).
6. **Die Doku zur Doku ist veraltet.**
   - [`ARCHITECTURE.md`](./ARCHITECTURE.md) nennt noch `pinmap.ts`, `public/assets/`-SVGs und die Zeile „Add a Board → `pinmap.ts` → `boards.json` (manuell)“. Das widerspricht [`howto/add-or-update-board.md`](./howto/add-or-update-board.md).
   - [`howto/add-or-update-board.md`](./howto/add-or-update-board.md) und [`howto/sync-driver-pack.md`](./howto/sync-driver-pack.md) verwenden die Source-ID `tiny-arc-buddy`. In `sync-sources.json` heißt sie `tinyarcbuddy`, der Befehl schlägt also fehl.
   - [`ARCHITECTURE_TARGET.md`](./archive/ARCHITECTURE_TARGET.md) nennt das Pack `tinyarc-avr-v1`, tatsächlich heißt es `tinyarcbuddy-avr-v1`.
   - Für LLM-Agents ist das besonders teuer, weil sie den Docs vertrauen.

---

## 4. Empfehlungen nach ROI

| # | Maßnahme | Aufwand | Wirkung |
| :--- | :--- | :---: | :--- |
| 1 | **Lock-Gate für alle Sync-Ziele:** den Integritätstest auf jede `src/boards/*/sync.lock` und jedes `src/catalog/packs/*/pack-lock.json` verallgemeinern. Vorher die lokal ergänzten TinyArcBuddy-Felder upstream in `TinyArcBuddy:configurator/board.json` übernehmen und neu synchronisieren *(erledigt am 2026-12-18, `TinyArcBuddy@0693112`; Gate erledigt am 2026-12-18)*. | **S** | Verhindert stille Überschreibungen, die heute schon real sind. |
| 2 | **Doku-Drift beheben und absichern:** `ARCHITECTURE.md` (pinmap, public/assets, Task-Tabelle), Howto-IDs, README von k-comp-next und `AGENTS.md` §4 auf `npm run sync` umstellen. Dazu ein kleiner Test, der in Markdown erwähnte `npm run`-Skripte und `sync-sources`-IDs gegen die Realität prüft. | **S** | Agents folgen keinen falschen Anleitungen mehr. |
| 3 | **Eine Quelle pro Upstream-Version:** Ein Test prüft, dass `compile.coreVersion` und `packageIndexUrl` zum `ref` in `sync-sources.json` passen. Außerdem `pack:sync` auf `sync --source kcomp-avr-v2` reduzieren (`sync-manifest.mjs` entfernen) und keine Fallbacks auf `main` mehr zulassen. | **S** | Behebt die `rc4`/`rc5`-Abweichung, und es bleibt nur ein Sync-Pfad. |
| 4 | **Ein Schema-Besitzer und Validierung beim Erzeuger:** Der Configurator veröffentlicht versionierte Schemas (`$id`-URL). k-comp-next (hat `jsonschema` schon) und TinyArcBuddy validieren `pack-core` und `board.json` in ihrer CI dagegen. Die Kopien in `k-comp-next:schemas/` entfallen oder bekommen einen Drift-Check. k-comp-next liefert `board-driver-cpp`, danach den Alias `kcomp-avr` löschen. | **M** | Fehler fallen schon beim Erzeuger auf statt erst beim Sync. |
| 5 | **K-Comp V2 als Board-Bundle aus k-comp-next exportieren** (wie TinyArcBuddy): `configurator/{board.json, board.svg, l10n.*, presets.json}` plus Pack in einer `sync-sources`-Quelle (`kind: board-bundle`). Außerdem `kcomp-manifest.json` und `kcomp-board-profile.json` entfernen. | **M** | Alle externen Boards laufen über denselben Mechanismus; die Onboard-IDs liegen beim Erzeuger. |
| 6 | **Zuständigkeit für Moduldoku festlegen und Veraltetes erkennen:** Hardware- und Didaktikinhalte gehören nur in `catalog/modules/*/guide.*.md`. k-comp-next behält nur treiberspezifische Inhalte (API, Treiber-Pitfalls, Beispiel). `sourceHash`-Prüfung nach dem Muster von `l10n-stale` auch für k-comp-next-Markdown und Board-l10n. Board-spezifische Phrasen in Guides durch automatisch generierte Abschnitte oder Platzhalter ersetzen. | **M** | Etwa 50 % weniger Übersetzungsaufwand pro Modul; Board #4 erbt keinen falschen Text. |
| 7 | **Fähigkeiten deklarieren statt MCU-Namen prüfen:** `mcu.family === …`, `mcu === 'esp32s3'` und `onboard_*`-Literale durch Board-Flags ersetzen (z. B. `capabilities.i2cPinMux`, `nativeUsb`, `timerPwm`, Onboard-`role`). `selftestRole` existiert schon als Vorbild. `fixedPinByMcu` und MCU-Listen aus den Treiber-Metas streichen, Kompatibilität über Familie oder Fähigkeiten ableiten. Das `protocol`-Enum für Plugins öffnen. | **L** | Der eigentliche Schlüssel dafür, dass RP2040/C6 ohne Core-Änderungen funktionieren. |
| 8 | **Gemeinsame Werkzeuge für Pack-Erzeuger:** TinyArcBuddy auf das Muster von k-comp-next umstellen (`meta.json` plus `docs/<slug>/{en,de,sq}.md` statt Python-Literalen). Den Generator und die Liste verbotener Begriffe als eine geteilte Python-Komponente nutzen (vendored oder Release-Asset). CI-Schritte in k-comp-next als wiederverwendbaren Workflow zusammenführen. | **M–L** | Ein Erzeuger-Pfad für jedes künftige Board-Repo. |

**Reihenfolge:** Die Punkte 1–3 sind je etwa ein halber Tag und sollten vor dem nächsten Sync erledigt sein. Punkt 7 ist der größte Brocken, lohnt sich aber erst kurz vor Board #4 und lässt sich gut mit einem RP2040-Litmus-Test kombinieren (nach dem Vorbild von [`src/__tests__/tinyarc-litmus.test.ts`](../src/__tests__/tinyarc-litmus.test.ts)).

---

## 5. Was bereits sehr gut gelöst ist und nicht umgebaut werden sollte

- **`sync-sources.json` mit SHA-256-Locks und dem Konzept `board-bundle`/`driver-pack`:** Das ist das richtige Modell. Es fehlen nur die Hash-Prüfung und ein einheitlicher Pfad.
- **`boards:sync-server` plus `--check` und `install-toolchains.mjs` mit `INSTALL_GROUPS`:** Neue Boards brauchen wirklich keine Dockerfile-Änderung.
- **Automatisches Finden per Vite-Glob** für Boards, Packs und Module, ohne Registry-Änderungen.
- **Der Ein-Ordner-Vertrag** (`board.json`, `board.svg`, `l10n.<lang>.json`, `presets.json`) und **`catalog/modules/<id>/`** mit EN-first `guide.*.md`.
- **`l10n:stale` mit `sourceHash`, `i18n-tool set` (atomar für drei Sprachen) und `i18n:check`** (1699 Keys, 100 % Parität): genau das richtige Modell für LLM-Übersetzungen, nur nicht überall angewendet.
- **Das zweiteilige Driver-Pack** (`pack-core` plus lazy `pack-l10n.<lang>`) und **`pack:inspect`** als kontextschonender Zugang.
- **`check-boundaries.mjs`:** Layer-DAG, DOM-freier Core, LOC-Ratchet, SPDX.
- **k-comp-next:** `kcomp.meta.json` direkt neben dem Header, Drift-Checks zwischen Header und Meta, CI kompiliert alle Beispiele und `codeTemplates`, reproduzierbarer Board-ZIP mit doppeltem SHA-Vergleich.
- **TinyArcBuddy als Litmus-Test**, `flashProfile: external-programmer` und `capabilities.supportsExternalModules`: Das hat bewiesen, dass der Vertrag trägt.
