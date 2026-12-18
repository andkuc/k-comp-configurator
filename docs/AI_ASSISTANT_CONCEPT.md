# K-Comp Configurator — Konzept: Optionaler AI-Assistent & RAG-Wissensbasis (`#32`)

> **Status:** `FROZEN / ON HOLD` (getrackt in [`docs/BACKLOG.md`](./BACKLOG.md) als `#32` · Wiederaufnahme-Checkliste in [`AI_ASSISTANT_RESUME.md`](./AI_ASSISTANT_RESUME.md))  
> **Eingefrorener Stand:** Phase 0 (`scripts/export-rag-docs.mjs`) und Phase 1 (`src/extensions/ai-assistant/`, inkl. optionalem Dev-Proxy `/_dev-ai`) sind umgesetzt und pausieren bis zur Klärung der offenen Cluster-/CORS-/Schüler-Token-Punkte (Abschnitt 6.2).  
> **Leitprinzip:** **100 % optional, schul- & herstellerneutral, 0 KB Overhead wenn inaktiv und rückstandsfrei aus der Architektur herauslösbar („Clean-Eject-Design“).**

---

## 1. Motivation & Kernidee

Im Unterricht kommen zunehmend kleine, lokal betriebene Open-Weight-LLMs (z. B. über Ollama + Open WebUI / vLLM auf einem lokalen Cluster mit individuellen Schüler-Access-Tokens und Lehrer-Wissensbasis) zum Einsatz.

Allein gelassen halluzinieren kleinere lokale Modelle (7B–32B) bei Embedded-Projekten häufig bei Pin-Nummern, `kcomp_*.h`-Funktionssignaturen, AVR-Timer-/SRAM-Grenzen oder ESP32-Strapping-Pins. **K-Comp Configurator kennt diese Fakten jedoch bereits zu 100 % deterministisch.**

Das Zielbild verbindet beide Stärken:

1. **Deterministischer Live-Kontext (aus dem Configurator):** Board, echte Verdrahtung, aktive Warnungen der 14 Regeln, ausschließlich die exakten APIs & Pitfalls der *tatsächlich platzierten* Module aus `kcomp-driver-pack/3`, Struktur-Muster sowie optional Compiler-Fehler und Serial-Log-Auszüge.
2. **Kuratierte RAG-Wissensbasis (auf dem LLM-Server):** Automatisch aus dem bestehenden SSOT exportierte, chunk-optimierte Markdown-Unterlagen (Boards, Katalog-Auswahlmatrix, Physik-Guides, öffentliche Treiber-APIs, 23 Struktur-Muster + Anti-Patterns, Troubleshooting) ergänzt durch eigene Unterrichts- und Projektunterlagen der Lehrperson.
3. **Kontrollierte Konsole („Vibe Coding light“, kein autonomer Agent):** Schüler nutzen das LLM als kontextbewussten Sparringspartner (Erklären, Strukturieren, Debuggen, Code-Snippets), bleiben aber aktiv Handelnde; Compiler-`Verify` und `@KTEST`-Selbsttest bleiben die verbindliche Realitätsprüfung.

---

## 2. Nicht-verhandelbare Leitplanken & Clean-Eject-Architektur

Da ein lokaler LLM-Server nur in bestimmten Unterrichtsszenarien verfügbar ist und die Kern-App jederzeit **100 % serverless** und wartungsarm bleiben muss, gelten strenge Isolationsregeln:

### 2.1 Drei unabhängige Deaktivierungs-Ebenen

| Ebene | Mechanismus | Effekt |
| :--- | :--- | :--- |
| **1. Build-Time Kill-Switch** | Env-Flag `VITE_ENABLE_AI_ASSISTANT=false` | Vite tree-shaked das gesamte Extension-Paket vollständig aus dem Build (**0 KB JS/CSS**, keine Settings-Sektion, kein DOM-Einstiegspunkt). |
| **2. Runtime Default AUS** | Ohne konfiguriertes AI-Server-Profil komplett verborgen | Haupt-UI bleibt 100 % unverändert; kein Lazy-Chunk wird geladen. Aktivierung nur bewusst über *Settings → Optional AI Assistant* oder explizit bestätigten URL-Parameter (`?ai=<url>&aiModel=<id>&aiLabel=<name>`). |
| **3. Feature-Toggle** | Aus/Ein-Schalter in der Extension-Konfiguration | Sofortiges Ausblenden von Toolbar-Button und Side-Drawer ohne Löschen der Server-URL. |

### 2.2 Rückstandsfreie Entkopplung („Clean-Eject-Design“)

Der AI-Assistent wird **nicht** über `core/`, `store/`, `workspaces/` oder `ui/` verteilt, sondern als **autarkes Extension-Paket** isoliert:

```text
  Bestehende 4 Schichten (wissen NICHTS von AI)
  ┌─────────────────────────────────────────────────────────────────────┐
  │ src/types/ · src/boards/ · src/catalog/ · src/core/ · src/services/ │
  │ src/store/ · src/workspaces/ · src/ui/                              │
  └──────────────────────────┬──────────────────────────────────────────┘
                             │ liest NUR bestehende Read-Only-Verträge
                             │ (projectStore, appBus, settingsStore,
                             │  DriverPackRegistry, generische UI-Slots)
                             ▼
  Autarke Extension (lazy-loaded via 1 Bootstrap-Hook in src/main.ts)
  ┌─────────────────────────────────────────────────────────────────────┐
  │ src/extensions/ai-assistant/                                        │
  │   ├── types.ts            Strict TS Verträge (DOM-frei)             │
  │   ├── context-builder.ts  Deterministischer Kontext-Packer (DOM-frei│
  │   ├── http-client.ts      OpenAI-kompatibler Fetch/SSE-Client       │
  │   ├── ai-store.ts         Eigener Storage (sessionStorage + local)  │
  │   ├── drawer-view.ts      Side-Drawer UI + Kontext-Chips (lazy)     │
  │   ├── settings-panel.ts   Eigene Settings-Sektion via Slot          │
  │   └── index.ts            mountAiAssistant() / dispose()            │
  │ src/styles/ai-assistant.css                                         │
  │ src/__tests__/ai-assistant.test.ts                                  │
  └─────────────────────────────────────────────────────────────────────┘
```

**Harte Entkopplungs-Garantien:**
- **Zero Kern-Imports:** Keine Datei in `src/types/`, `src/boards/`, `src/catalog/`, `src/core/`, `src/services/`, `src/store/`, `src/workspaces/` oder `src/ui/` darf jemals aus `src/extensions/ai-assistant/` importieren.
- **Zero Schema-Verschmutzung:** Keine AI-Felder in `.kcomp.json` (`kcomp-project/1`), `#cfg=`-Share-Links oder `kcomp_settings_v1`. Die Extension verwaltet ihren eigenen isolierten Storage (`kcomp_ai_profiles_v1` in `localStorage` für unkritische Profil-Metadaten; Access-Tokens standardmäßig nur in `sessionStorage` unter `kcomp_ai_token_v1`).
- **Generische Andockstellen statt Spezialcode:**
  - **Ein einziger Bootstrap-Hook** (~5 Zeilen) in `src/main.ts`, abgesichert über `import.meta.env.VITE_ENABLE_AI_ASSISTANT !== 'false'` und dynamisches `import('./extensions/ai-assistant')`.
  - **Generischer Settings-Slot** im Settings-Modal (z. B. leerer Extension-Container / Bus-Hook `settings:mountExtensions`), damit `src/ui/modals/settings.ts` keinen AI-Code enthält.
  - **Generische Read-Only-Snapshots am `appBus`** (z. B. letzte Compiler-Diagnostik und letzte Serial-Monitor-Zeilen), die auch für andere Diagnose-Tools nützlich sind.
- **Clean-Eject-Checkliste (vollständiges Entfernen in < 5 Minuten):**
  1. `src/extensions/ai-assistant/`, `src/styles/ai-assistant.css` und `src/__tests__/ai-assistant.test.ts` löschen.
  2. Den 5-Zeilen-Hook in `src/main.ts` sowie den `ai.*`-Block in `src/i18n/` entfernen.
  3. `npm run check` läuft sofort wieder grün – ohne Datenmigration, ohne gebrochene Imports, ohne Auswirkungen auf Kern-Tests.

**Weitere Repo-Regeln (`AGENTS.md`):**
- **Zero neue npm-Dependencies:** Reines Browser-`fetch()`, `ReadableStream` (SSE-Streaming) und `AbortController`.
- **Schul- & Anbieterneutral:** Kein harter Servername, kein Marken-/Produkt-Lock-in und kein Schulname im Code oder in Docs. Ein konkretes Cluster-Preset wird ausschließlich als benutzerdefiniertes Profil bzw. per `?ai=...`-Link konfiguriert.
- **Strict TS & DOM-Free Core:** `src/extensions/**/*.ts` vollständig unter `strict: true` (`tsconfig.json`); `types.ts`, `context-builder.ts`, `http-client.ts` und `ai-store.ts` bleiben 100 % DOM-frei und deterministisch unit-testbar.

---

## 3. Pädagogisches Design & UX der Konsole

### 3.1 Skill-Preset-adaptives Verhalten
Der Assistent liest das aktive `SkillLevelPreset` aus `settingsStore` und passt Instruktion und Antworttiefe automatisch an:

| Skill-Preset | Rolle des Assistenten | Grenzen |
| :--- | :--- | :--- |
| **`Beginner`** | **Sokratischer Coach:** Erklärt Hardware-Physik & Warnungen verständlich, nennt passende Struktur-Muster, gibt Denkanstöße und kurze Beispiel-Snippets (max. ~15 Zeilen). | Keine unreflektierten Komplettlösungen. |
| **`Intermediate`** | **Entwicklungs-Begleiter:** Hilft bei Programmstruktur, Zustandsautomaten, Non-Blocking-Loops, gezielten Funktionen und systematischem Debugging. | Fokus auf nachvollziehbaren, schrittweisen Code. |
| **`Professional`** | **Engineering-Sparringspartner:** Kompakt, direkt, technisch präzise inkl. Speicher-, Timing- und Architektur-Trade-offs. | Keine unnötige Prosa. |

### 3.2 Read-Only jetzt – konfigurierbare Fähigkeiten später
- **Phase 1 (Verbindlicher Start):** Strikt **Read-Only** (`capabilityMode: 'readonly'`). Der Assistent liest Kontext, erklärt Probleme und liefert kopierbare Code-Snippets. Er verändert niemals automatisch Verkabelung, Pins oder Projektzustand.
- **Spätere Ausbaustufe (konfigurierbar):** Über ein explizites Capability-Setting (`'readonly' | 'suggest-code' | 'suggest-patterns'`) kann der Assistent ab `v0.5.0+` kontrollierte 1-Klick-Vorschläge anbieten (z. B. Snippet mit Diff-Vorschau in den Editor übernehmen oder ein Struktur-Muster vorschlagen) – **immer mit expliziter Schüler-Bestätigung**, niemals als autonomer Agent.

### 3.3 Side-Drawer-UX & Kontext-Transparenz
- **Globaler, einklappbarer Side-Drawer (rechts):** Über alle Workspaces (*Hardware | Program | Device*) hinweg nutzbar, sodass Schaltplan, Warnungen, Compiler-Log und Serial-Monitor beim Chatten sichtbar bleiben.
- **Sichtbare Kontext-Chips über dem Eingabefeld:**
  - `[✓ Hardware & Warnungen]` (Board, Pins, I²C-Adressen, DIPs, SRAM/USB, aktive Regel-Warnungen)
  - `[✓ Modul-APIs]` (nur Signaturen, `update*()`-Kadenz & Pitfalls der *aktuell platzierten* Module)
  - `[✓ Code-Gerüst]` (generierter Sketch & aktive Struktur-Muster)
  - `[  Compiler-Fehler]` (sanitized `parseCompilerDiagnostics`-Ausgabe, automatisch angeboten bei Compile-Fehler)
  - `[  Serial-Log]` (letzte ~30 Zeilen Serial Monitor / `@KTEST`-Output)
  - `[  Eigener Code]` (in Phase 1 optionales Paste-Feld; ab `v0.5.0` automatisch aus dem Program-Workspace-Editor)
- **„Was wird gesendet?“-Vorschau:** Aufklappbarer Inspektor inkl. grober Token-Schätzung – fördert bewusstes *Context Engineering* und volle Datentransparenz.
- **Schnellaktionen:** z. B. *„Aktuelle Warnungen erklären“*, *„Letzten Compiler-Fehler analysieren“*, *„Passendes Struktur-Muster vorschlagen“*.

---

## 4. Deterministisches Context-Packing & Schutz kleiner Cluster

### 4.1 Vollständige Workspace-Kontext-Matrix (Read-Only-Quellen)

Der Assistent erhält über `context-builder.ts` ein vollständiges, aber kompakt als Markdown verdichtetes Abbild des aktuellen Workspaces – ausschließlich über bestehende Read-Only-Verträge (ohne Kern-Abhängigkeiten):

| Kontext-Bereich | Enthaltene Workspace-Informationen | Quelle (Read-Only) | Verfügbarkeit |
| :--- | :--- | :--- | :--- |
| **Board & Komponenten** | Aktives Board (MCU, Spannung, Takt), alle platzierten Module inkl. **exakter Pin-Belegung**, optionaler Pins, gewählter **I²C-Adresse**, **3.3 V / 5 V-Rail**, DIP-Schalter (`dipStates`), UART-Zuweisungen (`uartAssignments`), **alle Warnungen der 14 Regeln**, SRAM-Schätzung, USB-Strombudget & Netzliste | `projectStore.getDerived()` (`DerivedWorkspace`) + `state.active` | Sofort (Phase 1) |
| **Modul-APIs & Pitfalls** | Exakte Header, Funktionssignaturen, `update*()`-Kadenz und bekannte Fallen **ausschließlich der aktuell platzierten Module** | `driver-pack-registry` (`kcomp-driver-pack/3`) | Sofort (Phase 1) |
| **Code & Struktur-Muster** | Aktives **Code-Profil** (`kcomp-avr`, `micropython-esp32`, `generic-scaffold`, `bare-metal`), alle konfigurierten **Struktur-Muster** inkl. Parametern (`state.codeBlocks`) sowie der **komplette generierte Sketch** | `appBus.invoke('codegen:getSketch')` + `state.codeBlocks` / `state.codeProfile` | Sofort (Phase 1) |
| **Einstellungen & UI-Kontext** | Aktives **Skill-Preset** (`Beginner` / `Intermediate` / `Professional` / `Custom`), relevante Feature-Flags (**niemals** Server-Tokens!), aktuelle **UI-Sprache** (`de` / `en` / `sq`) und aktiver **Workspace-Tab** (`hardware` / `program` / `device`) | `settingsStore.get()`, i18n-State, `workspace:changed` | Sofort (Phase 1) |
| **Compiler- & Serial-Logs** | Letzte bereinigte Compiler-Diagnostik (`parseCompilerDiagnostics`) + letzte ~30 Zeilen Serial Monitor / `@KTEST`-Ausgabe | 2 generische, AI-freie Read-Only-Hooks am `appBus` (z. B. `device:compileResult`, `device:getSerialTail`) | Phase 1 (minimaler generischer Bus-Hook) |
| **Eigener weiterbearbeiteter Code** | Extern in einer IDE angepasster Code (Phase 1: optionales Paste-/Datei-Feld im Chip „Eigener Code“ bzw. zuletzt im Device Workspace kompilierter Code; ab `v0.5.0`: direkt aus CodeMirror 6) | Drawer-Code-Chip (Phase 1) → Program-Workspace-Editor (Phase 2) | Phase 1 optional / Phase 2 automatisch |

### 4.2 Kontext-Budget, Cluster-Schutz & Token-Sicherheit

Kleine lokale Ollama-Cluster mit 20–30 gleichzeitigen Schülern reagieren extrem empfindlich auf aufgeblähte Prompts und Mehrfachklicks. Deshalb gelten harte technische Schutzmechanismen:

1. **Kompaktes Kontext-Budget (`context-builder.ts`):**
   - Zielgröße für den Live-Kontext (ohne Voll-Code): **600–1.200 Tokens** als strukturiertes Markdown (niemals unkomprimiertes Roh-JSON). Der vollständige Code wird über den `[✓ Code]`-Chip sauber getrennt angehängt und in der *„Was wird gesendet?“*-Vorschau transparent angezeigt.
   - **Selektive API-Injektion:** Es werden ausschließlich die API-Signaturen und Pitfalls der aktuell platzierten 2–6 Module mitgeschickt – 0 % Retrieval-Fehler bei Pin- und Funktionsnamen, minimaler Token-Verbrauch.
   - **Sliding Window für Chat-Verlauf:** Standardmäßig die letzten 6–8 Turns (konfigurierbares Zeichen-/Token-Limit).
2. **Cluster-Schutz im Client (`http-client.ts`):**
   - **SSE-Streaming** für sofortiges visuelles Feedback.
   - **1-Request-Sperre + `AbortController` („Abbrechen“)** verhindert Mehrfach-Submits bei Wartezeiten in der Server-Queue.
   - **Saubere Fehlerklassifikation:** Klare Meldungen für `401/403` (Token prüfen), `429/503` (Cluster ausgelastet – kurz warten), `Timeout` und `CORS/Netzwerk`.
3. **Token-Sicherheit (BYOD + geteilte Labor-PCs):**
   - Access-Token standardmäßig **nur in `sessionStorage`** (nach Schließen des Browser-Tabs automatisch gelöscht).
   - Explizite Opt-in-Checkbox *„Token auf diesem Gerät merken“* (für eigene Laptops) + jederzeit erreichbarer **Logout / Token löschen**-Button.
   - URL-Parameter `?ai=<url>` übernimmt **niemals** Tokens und aktiviert den Server erst nach expliziter Nutzerbestätigung (analog `?compiler=`).

---

## 5. Wissensbasis-Strategie für das Cluster-LLM (RAG)

Die Wissensbasis teilt sich sauber in **automatisch generiertes K-Comp-Wissen** (Null Doppelpflege) und **manuelle Unterrichtsmaterialien**:

### 5.1 Automatischer RAG-Export (`scripts/export-rag-docs.mjs` → `npm run docs:export-rag`)
Ein Zero-Dependency-CLI-Skript generiert aus dem bestehenden SSOT (`src/boards/`, `src/catalog/components.json`, `src/catalog/packs/kcomp-avr-v2/`, `src/core/patterns/`) saubere, chunk-freundliche Markdown-Dateien (`dist-rag/<lang>/`):

| Export-Ordner / Datei | Inhalt | Nutzen im RAG |
| :--- | :--- | :--- |
| `01-boards/<board>.md` | Pinout, 3.3 V / 5 V Logik, DIP S1, Timer1/Timer2, Strapping-Pins, ADC2/Wi-Fi, Reset/Flash | Präzise Hardware-Fakten pro Board |
| `02-catalog-overview.md` | Kompakte Auswahlmatrix aller Module (Kategorie, Bus, Spannung, Kardinalität, Zweck) | Bauteilwahl & Projektplanung im Chat |
| `03-modules/<id>.md` | 1–2 Seiten pro Modul: Physik-Guide + öffentliche API + `update*()`-Kadenz + Pitfalls + Minimalbeispiel | Saubere, in sich geschlossene Modul-Chunks |
| `04-structure-patterns/<id>.md` | Die 23 Struktur-Muster inkl. Einsatzfall, Anti-Pattern und idiomatischem Beispiel | Einheitliches Vokabular zwischen Configurator & LLM |
| `05-troubleshooting.md` | `@KTEST`-Interpretation, I²C-Scan-Diagnose, Top-15-Laborfehler | Schnelle Hilfe bei typischen Hardware-/Software-Fallen |

### 5.2 Manuelle Unterrichts-Ordner (außerhalb des offenen Repos)
- Aufgabenstellungen, Projekt-Briefings, Meilenstein-Checklisten, Bewertungs- & Protokollvorgaben.
- Server-System-Prompt / Persona im Admin-Interface (Sprache, Tonfall, Labor-Sicherheitsregeln, Verbot von erfundenen APIs).

### 5.3 Bewusst NICHT in den RAG-Upload
- **Keine rohen 50–1500-seitigen IC-Datenblätter (PDF):** Register-Bitfelder und Fußzeilen zerstören das Chunking bei kleinen Modellen. Bei Bedarf stattdessen 1-Seiten-Markdown-Fact-Sheets nutzen.
- **Keine internen `.cpp`-Implementierungen der Bibliotheken:** Verleitet das Modell zu internen Helper-Calls statt der öffentlichen Schüler-API.
- **Keine großen JSON-Dateien (`components.json`, `pack-*.json`)** und **keine veralteten v1-Dokus parallel zu v2**.

---

## 6. Technische Rahmenbedingungen & Verifikations-Checkliste

### 6.1 Geklärte Annahmen (Ziel-Architektur)
- **OpenAI-kompatible REST-Schnittstelle (`openai-completions`):** `http-client.ts` hängt `/chat/completions` und `/models` direkt an die konfigurierte `baseUrl` an (kein hartcodiertes `/v1`), sodass sowohl Open-WebUI-Pfade (`.../api`) als auch Standard-Gateways (`.../v1`) ohne Umbau funktionieren. Authentifizierung via `Authorization: Bearer <token>`.
- **Zielmodell-Klasse:** Kompakte lokale Open-Weight-Modelle (z. B. 9B-Klasse wie Qwen3.5-9B, `reasoning: false`, großes technisches Kontextfenster ~128k, ~8k Max-Output; später nahtlos gegen größere Modelle hinter demselben Preset austauschbar). Sicherheitshalber unterstützt der Client optionales Ausblenden/Filtern von `<think>...</think>`-Blöcken bzw. `reasoning_content`.
- **RAG & System-Prompt:** Knowledge Base wird serverseitig an ein festes **Model-Preset** gekoppelt; ein serverseitiger System-Prompt ist setzbar und kann durch Client-Instruktionen ergänzt werden.
- **Upload-Format & Kapazität:** Direkter `.md`-Upload unterstützt (ideal für chunk-sauberes Retrieval), großzügiges Speicherlimit (>> 2 MB Gesamtgröße des K-Comp-Exports), Dateien sollen beim Release-Update sauber ersetzbar sein.
- **Zugriff:** Individuelle Schüler-Access-Tokens mit Zugriff auf das freigegebene Model-Preset.

### 6.2 Noch live zu verifizieren (vor Produktiv-Einsatz von Phase 1)
- [ ] **CORS aktiv am Reverse-Proxy / Open WebUI freischalten & testen (oder Same-Origin Self-Hosting nutzen):** Aktuell blockiert der `OPTIONS`-Preflight auf `/api/models` mit HTTP `400` (fehlender `Access-Control-Allow-Origin`-Header). Für Produktivbetrieb gibt es drei dokumentierte Wege in [`docs/SELF_HOSTING.md`](./SELF_HOSTING.md) + fertige Nginx-/Caddy-Vorlagen unter [`deploy/`](../deploy/): (a) `CORS_ALLOW_ORIGIN` auf dem LLM-Server (für GitHub Pages), (b) Unterpfad `/kcomp/` auf demselben Host wie das LLM (automatisch Same-Origin), oder (c) eigene Domain mit Allowlist-Reverse-Proxy (`/ai-api/<provider>` — relative Pfade werden vom Client direkt unterstützt).
  - *Temporärer lokaler Test-Workaround (nur `npm run dev`):* Über `VITE_DEV_AI_PROXY_TARGET=https://<llm-host>/api` in der git-ignorierten `.env.local` stellt `vite.config.ts` den Same-Origin-Proxy `/_dev-ai` bereit (0 KB Auswirkung auf den Produktiv-Build). Nach produktiver CORS-Freigabe wird wieder direkt die HTTPS-Base-URL genutzt.
- [ ] **Ungepuffertes SSE-Streaming testen:** Prüfen, ob `"stream": true` durch den Reverse-Proxy (z. B. `proxy_buffering off`) tatsächlich inkrementell im Browser ankommt und nicht erst am Ende gepuffert ausgeliefert wird.
- [ ] **Schüler-Token-Smoke-Test:** Mit einem echten **Schüler-Token** (nicht nur Admin/Lehrer) prüfen, ob `GET <baseUrl>/models`, `POST <baseUrl>/chat/completions` auf das Model-Preset, serverseitiges RAG über die API sowie die System-Prompt-Ergänzung (statt Überschreibung) wie erwartet greifen.
- [ ] **Re-Upload-Verhalten prüfen:** Beim Hochladen einer aktualisierten `.md`-Datei testen, ob alte Chunks ersetzt werden (keine v1/v2-Duplikate in der Collection).

---

## 7. Stufenplan

| Phase | Umfang | Voraussetzung / Ziel |
| :--- | :--- | :--- |
| **Phase 0 – Klärung & RAG-Pilot** | 6-Punkte-Checkliste klären + `scripts/export-rag-docs.mjs` (`npm run docs:export-rag`) bauen → Markdown-Export im Web-Interface mit 10 realistischen Schülerfragen testen. | Null Änderungen an der Web-App; validiert früh die Antwortqualität des lokalen Modells. |
| **Phase 1 – Isolierte Read-Only-Konsole** | `src/extensions/ai-assistant/` (Build-Flag, Default AUS, `sessionStorage`-Token, `context-builder.ts`, OpenAI-SSE-Client, lazy Side-Drawer mit Kontext-Chips & Vorschau) + Unit-Tests. | Nach Klärung von Phase 0 (unabhängig von `v0.5.0` nutzbar). |
| **Phase 2 – Program-Workspace-Anbindung (`v0.5.0+`)** | Automatischer „Eigener Code“-Kontext-Chip aus CodeMirror 6 + optional konfigurierbare 1-Klick-Snippet-/Muster-Vorschläge mit Diff-Bestätigung. | Baut auf dem `v0.5.0` Program Workspace auf; bleibt weiterhin über die Extension-Grenze vollständig entfernbar. |
