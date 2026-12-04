# TODO — Optionaler AI-Assistent (Lokaler Test & Live-Abnahme)

> **Status: EINGEFROREN / ON HOLD**  
> Der aktuelle Stand (Phase 0 RAG-Exporter `scripts/export-rag-docs.mjs` + Phase 1 Clean-Eject Extension `src/extensions/ai-assistant/` + optionaler Dev-Proxy `/_dev-ai`) wird **für den Moment bewusst eingefroren** und zu gegebener Zeit wieder aufgenommen, sobald alle externen Punkte mit dem Cluster-Betreiber (CORS, Streaming, Schüler-Token-Zugriff) geklärt sind.  
> **Auswirkung auf die Kern-App:** Keine – die Extension ist standardmäßig aus (0 UI-Fußabdruck) und kann jederzeit per `VITE_ENABLE_AI_ASSISTANT=false` vollständig aus dem Build ausgeschlossen werden. Details siehe [`docs/AI_ASSISTANT_CONCEPT.md`](./docs/AI_ASSISTANT_CONCEPT.md), [`docs/SELF_HOSTING.md`](./docs/SELF_HOSTING.md) (inkl. Nginx-/Caddy-Templates unter [`deploy/`](./deploy/)) und [`docs/BACKLOG.md`](./docs/BACKLOG.md) (`#32`).

---

## A. Sofort lokal testen (heute via Dev-Proxy)

- [ ] **1. `.env.local` im Projekt-Root anlegen** *(wird von `.gitignore` ignoriert, niemals committen!)*:
  ```dotenv
  VITE_DEV_AI_PROXY_TARGET=https://<dein-llm-host>/api
  ```
- [ ] **2. Dev-Server neu starten** *(damit Vite `.env.local` einliest)*:
  ```bash
  npm run dev
  ```
- [ ] **3. Profil im Configurator eintragen** (*Project → Settings → KI-Assistent*):
  - **Persönliches Access Token** einfügen → **Speichern** (bleibt standardmäßig nur in `sessionStorage`).
  - **Neues Profil hinzufügen:**
    - Name: z. B. `Local LLM (Dev)`
    - Base URL: `http://localhost:5173/_dev-ai`
    - Modell-ID: zunächst gewünschte ID (oder nach Klick auf **Testen** die exakte API-ID aus der Liste übernehmen — in Open WebUI oft kleingeschrieben, z. B. `k-comp-configurator`).
- [ ] **4. Verbindung & Chat durchtesten:**
  - Auf **Testen** klicken → sollte **Online** + Anzahl sichtbarer Modelle anzeigen.
  - Oben rechts auf **✦ `<Profilname>`** klicken → Side-Drawer öffnet sich.
  - Ein paar Module im Hardware-Tab platzieren (z. B. BMP280 + Servo) → im Drawer **„Was wird gesendet?“** aufklappen und prüfen, ob Board, Pins, Warnungen, Modul-APIs und Code enthalten sind.
  - Testfrage stellen und prüfen:
    - Kommt die Antwort **inkrementell per Streaming**?
    - Greift die **RAG-Wissensbasis** auch über die REST-API?
    - Sind **keine** `<think>...</think>`-Reste sichtbar?
    - Funktioniert der **Kopieren**-Button an Codeblöcken und der **Abbrechen**-Button?

---

## B. Mit dem Cluster-Betreiber klären (für Produktivbetrieb ohne Dev-Proxy)

Folgende Nachricht kann direkt an den Betreiber weitergeleitet werden:

> *Für die Browser-Integration (K-Comp Configurator) blockiert aktuell der `OPTIONS`-Preflight auf `/api/models` mit `400` (fehlender `Access-Control-Allow-Origin`-Header). Bitte die Origin(s) `https://andkuc.github.io` (und zum Entwickeln `http://localhost:5173`) freischalten:*
> - *Falls **Open WebUI** CORS verwaltet: in der Env-Konfiguration `CORS_ALLOW_ORIGIN` um diese Origins ergänzen (mit `;` getrennt).*
> - *Alternativ am **Reverse-Proxy**: `Access-Control-Allow-Origin`, `Access-Control-Allow-Methods: GET, POST, OPTIONS`, `Access-Control-Allow-Headers: Authorization, Content-Type` setzen und `OPTIONS` mit `204` ohne Auth durchlassen (nicht doppelt in Proxy **und** Open WebUI setzen).*
> - *Für flüssiges Streaming: `proxy_buffering off` für `/api/chat/completions` aktivieren.*

- [ ] CORS-Freigabe durch Betreiber erhalten
- [ ] Im Configurator wieder direkt die echte HTTPS-Base-URL (`https://<dein-llm-host>/api`) eintragen und **Testen** ohne Dev-Proxy verifizieren
- [ ] Danach ggf. `.env.local` wieder entfernen (oder nur für lokales Debugging behalten)

---

## C. Live-Verifikation mit Schüler-Token & Wissensbasis

- [ ] **Schüler-Token-Test:** Mit einem echten Schüler-Account-Token (nicht Lehrer/Admin) prüfen, ob `GET /models`, `POST /chat/completions` auf das Model-Preset und serverseitiges RAG funktionieren *(Preset in Open WebUI für Schülergruppe freigegeben?)*.
- [ ] **System-Prompt-Merge prüfen:** Verifizieren, dass die Client-Skill-Instruktion (`Beginner` / `Intermediate` / `Professional`) den serverseitigen System-Prompt sinnvoll ergänzt und nicht ungewollt überschreibt.
- [ ] **Re-Upload-Test:** Bei einem Update von `k-comp-next` erneut `npm run docs:export-rag -- --lang=de --flat` ausführen und prüfen, ob geänderte `.md`-Dateien in der Knowledge Base sauber ersetzt werden (keine v1/v2-Duplikate).

---

## D. Lokaler Gesamt-CI-Check & optionaler Clean-Eject

- [ ] Einmal lokal im Terminal `npm run check` ausführen (inkl. `vitest` & `vite build`).
- [ ] **Falls der AI-Assistent in einem öffentlichen Build komplett ausgeschlossen werden soll:**
  `VITE_ENABLE_AI_ASSISTANT=false npm run build` (0 KB Bundle-Anteil).
