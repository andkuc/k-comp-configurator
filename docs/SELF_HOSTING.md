# K-Comp Configurator — Self-Hosting & Reverse-Proxy Guide

This guide explains how **K-Comp Configurator** runs in production, how to host it on your own server, why browsers enforce **CORS** on external LLM APIs, and how to set up a secure, provider-independent **Same-Origin Reverse Proxy** (Nginx or Caddy) without creating an open proxy.

---

## 1. How K-Comp Configurator Works in Production

`npm run build` outputs **100% static files** into `dist/` (HTML, JavaScript, CSS, and Inkscape-safe SVGs). There is **no mandatory backend** — hardware wiring, constraint solving, code generation, lab sheets, Web Serial monitoring, live plotting/FFT, and browser flashing all execute locally inside the student's browser.

Two important deployment properties:
1. **Works at Root (`/`) or Any Subpath (`/kcomp/`):** `vite.config.ts` sets `base: './'`, so the exact same `dist/` bundle works unchanged at `https://kcomp.example.org/` **and** at `https://server.example.org/kcomp/`.
2. **HTTPS Is Mandatory for Hardware Features:** Modern browsers restrict **Web Serial** (Serial Monitor, MicroPython Raw-REPL, STK500v1 / esptool flashing) and **WebHID** (MCP2221 auto-reset) to **Secure Contexts** (`https://` with a valid certificate, or `http://localhost`). Serving over plain `http://192.168.x.x` will disable USB flashing and serial monitoring.

---

## 2. Why CORS Happens (Plain-English Overview)

**CORS** (*Cross-Origin Resource Sharing*) is a **browser-only security rule** — not a firewall or network error.

- An **Origin** is the combination of **scheme + hostname + port** (for example, `https://andkuc.github.io`, `http://localhost:5173`, `http://127.0.0.1:5173`, and `https://llm.example.org` are four distinct origins).
- When JavaScript running on **Origin A** sends an API request with an `Authorization: Bearer <token>` header to **Origin B**, the browser first sends an automatic **`OPTIONS` preflight** request asking Origin B whether Origin A is allowed.
- If Origin B does not return an explicit `Access-Control-Allow-Origin` header matching Origin A, **the browser blocks the request** — even if the URL and API key are 100% valid.
- That is why Python scripts, `curl`, CLI tools, and the LLM's own web UI work immediately while a browser app hosted on a different domain gets blocked unless either:
  1. the LLM server explicitly allows the configurator's origin (`CORS_ALLOW_ORIGIN`), **or**
  2. both the configurator and the LLM API are served through the **same origin** via a reverse proxy.

> [!CAUTION]
> **Never build an Open Proxy (SSRF risk):** A shared server proxy must **never** forward arbitrary target URLs supplied by the browser (e.g., `/proxy?target=https://...`). That would create a Server-Side Request Forgery (SSRF) vulnerability allowing attackers to probe internal networks or abuse your server IP. Always define allowed upstream targets **server-side** using a fixed allowlist.

---

## 3. Comparing the 4 Hosting Scenarios

| Scenario | How It Works | CORS Status | Best For |
| :--- | :--- | :--- | :--- |
| **1. GitHub Pages (100% Serverless)** | Static `dist/` hosted on GitHub Pages. No server to maintain. | Direct browser calls only work with LLM servers that allow your origin (`CORS_ALLOW_ORIGIN` or local Ollama with `OLLAMA_ORIGINS`). | Public use, zero infrastructure, automatic updates on `git push`. |
| **2. Subpath on the Same Host as Your LLM** *(e.g. `https://llm.example.org/kcomp/`)* | Existing reverse proxy serves `dist/` at `/kcomp/` alongside the LLM API at `/api`. | **Zero CORS!** Browser sees the same origin, so users enter `https://llm.example.org/api` directly. | Fastest self-hosted setup when you already run an OpenAI-compatible LLM (e.g., Open WebUI / Ollama) on HTTPS. |
| **3. Dedicated Host with Provider Allowlist Proxy** *(e.g. `https://kcomp.example.org/` + `/ai-api/<provider>`)* | One reverse proxy (Nginx/Caddy) serves `dist/` at `/` and proxies explicit allowlisted routes (`/ai-api/local-llm`, `/ai-api/openai`, `/ai-api/openrouter`, …) plus optional `/compile-api/`. | **Zero CORS** for every allowlisted provider, regardless of whether the upstream supports browser CORS. | Institutions wanting a provider-independent setup (local cluster + optional cloud providers + optional central compile server). |
| **4. Local Development Only** (`npm run dev` + `.env.local`) | Vite dev server proxies `/_dev-ai` to `VITE_DEV_AI_PROXY_TARGET`. | Same-origin locally (`http://localhost:5173/_dev-ai`). **Never use Vite dev server in production.** | Local testing before configuring production CORS or a reverse proxy. |

> **No Code Fork Required:** Exact same `dist/` build runs on GitHub Pages and on self-hosted servers simultaneously. Users can always combine proxy routes (e.g., `/ai-api/local-llm`) with direct CORS-enabled endpoints (e.g., local Ollama on `http://localhost:11434/v1`) inside the AI Assistant settings panel.

---

## 4. Target Architecture (Scenario 3 — Same-Origin Reverse Proxy)

No second web server is required: the **single** reverse proxy that terminates HTTPS and serves `dist/` also handles the allowlisted `/ai-api/<provider>` routes (and optionally `/compile-api/`).

```text
┌────────────────────────────────────────────────────────────────────────────┐
│  Student Browser (Chrome / Edge / Firefox)                                 │
│  Open URL:  https://kcomp.example.org/                                     │
│                                                                            │
│   ├── App assets:     GET  https://kcomp.example.org/          (Same-Orig) │
│   ├── AI models:      GET  https://kcomp.example.org/ai-api/<id>/models    │
│   ├── AI chat (SSE):  POST https://kcomp.example.org/ai-api/<id>/chat/...  │
│   │                        Header: Authorization: Bearer <Student-Token>   │
│   │                                                                        │
│   └── Hardware USB:   Web Serial / WebHID ──────► [ K-Comp V2 / ESP32-S3 ] │
│                       (100% local in browser; never touches server)        │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │  HTTPS (Port 443, valid TLS cert)
                                     │  Single Origin -> 0 CORS preflights
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│  Single Reverse Proxy (Nginx / Caddy / Traefik)                            │
│                                                                            │
│   Route 1:  /*                                 ──► Static /srv/kcomp/dist  │
│                                                                            │
│   Route 2:  GET  /ai-api/<provider>/models     ──► Allowlisted LLM target  │
│             POST /ai-api/<provider>/chat/completions                       │
│             (all other /ai-api/* paths -> 404)                             │
│             • Buffering OFF (real SSE streaming & clean abort propagation) │
│             • Max request body 256 KB, timeout 120s                        │
│             • Pass-through Authorization header (never logged)             │
│                                                                            │
│   Route 3 (optional):                                                      │
│             /compile-api/*                     ──► server/compile-service  │
└───────────────────┬───────────────────────────────────────┬────────────────┘
                    │                                       │
                    ▼                                       ▼
        ┌───────────────────────┐              ┌────────────────────────────┐
        │ /srv/kcomp/dist/      │              │ Allowlisted LLM Backends   │
        │ Static frontend build │              │ (Local Open WebUI/Ollama,  │
        │                       │              │  OpenAI, OpenRouter, …)    │
        └───────────────────────┘              └────────────────────────────┘
```

---

## 5. Step-by-Step Self-Hosting Setup

### Step 1: Build the Static Bundle
```bash
git clone https://github.com/andkuc/k-comp-configurator.git
cd k-comp-configurator
npm ci
npm run build
```
Copy `dist/` to your web root (e.g., `/srv/kcomp/dist/`).

> **Build Without AI Assistant (0 KB Overhead):** If you want a build that completely excludes the optional AI Assistant extension (0 KB JS and 0 KB CSS):
> ```bash
> VITE_ENABLE_AI_ASSISTANT=false npm run build
> ```

### Step 2: Configure Your Reverse Proxy
Choose one of the ready-to-use templates in [`deploy/`](../deploy/):
- **Nginx:** [`deploy/nginx.conf.example`](../deploy/nginx.conf.example)
- **Caddy (automatic Let's Encrypt HTTPS):** [`deploy/Caddyfile.example`](../deploy/Caddyfile.example)

Replace the placeholder domain (`kcomp.example.org`) and upstream URL(s), keep only the provider blocks you want to allow, and reload Nginx/Caddy.

**Content-Security-Policy.** The app brings a policy along in `index.html`: the browser runs scripts only as files of the app, never one that a project file or a share link carries. Both templates send the same policy as a header and narrow it. The browser obeys both, so a header can only forbid more. Two parts are yours to adapt:

| Part of the header | Set to | Change it when |
| :--- | :--- | :--- |
| `connect-src` | `'self' http://localhost:8787` | the browser itself talks to another server. `'self'` covers the routes of your proxy (`/ai-api/…`, `/compile-api`), the second address is the compile service on the computer of the student. Add for example `https://compile.example.org`, or `http://localhost:11434` for a local Ollama. A server that is missing here looks as if it were off; the console of the browser (F12) names the policy as the reason |
| `frame-ancestors` | `'self'` | a page of another server shows the app in a frame, for example `'self' https://lms.example.org` for a learning platform |

Leave the rest as it is, `npm run check:arch` compares it with `index.html`. Without such a header (GitHub Pages, any plain web server) the policy in `index.html` holds alone. It allows every server, because the addresses of compile server and AI assistant are free to choose, so it does not keep data from being sent somewhere. A header with a short `connect-src` makes that harder, but it is no wall (a page can always open another address). What protects the data is that no foreign script runs in the first place.

### Step 3: Mandatory Proxy Security Checklist
Before going live, verify all 6 guardrails on your reverse proxy:
- [ ] **No Open Proxy:** Upstream hostnames are hardcoded in the proxy config (never taken from client query/header values).
- [ ] **Strict Path & Method Whitelist:** Only `GET .../models` and `POST .../chat/completions` are forwarded; every other path under `/ai-api/` returns `404`.
- [ ] **No Token Logging:** Do not log `$http_authorization` or request headers in access/error logs.
- [ ] **Unbuffered SSE Streaming:** `proxy_buffering off` (Nginx) or `flush_interval -1` (Caddy) is active so tokens stream immediately and clicking **Stop** aborts the upstream request.
- [ ] **Body Size & Timeout Limits:** Cap request bodies (e.g., `256 KB`) and set a sensible read timeout (`120s`).
- [ ] **Content-Security-Policy:** The header arrives with the page (`curl -sI https://kcomp.example.org/ | grep -i content-security`), and `connect-src` names only servers you use.

### Step 4: Share Ready-to-Use Classroom Links
Once hosted, you can give students a pre-filled link so nobody has to type URLs or model IDs (the configurator always asks for explicit user confirmation and **never** accepts tokens in URLs):

```text
https://kcomp.example.org/?ai=/ai-api/local-llm&aiModel=<preset-id>&aiLabel=Lab+AI
```

Or if hosted as a subpath on the LLM server itself (Scenario 2):

```text
https://llm.example.org/kcomp/?ai=/api&aiModel=<preset-id>&aiLabel=Lab+AI
```

Students confirm once, paste their personal Access Token (stored in `sessionStorage` by default — automatically cleared when the browser tab closes on shared lab PCs), and click **Test**.

---

## 6. Alternative: Staying on GitHub Pages with Direct CORS

If you prefer **zero self-hosting maintenance** and control the LLM server, simply allow your GitHub Pages origin on the LLM server instead of running a proxy:

- **Open WebUI:** Add your origin(s) to `CORS_ALLOW_ORIGIN` (semicolon-separated), e.g.:
  ```dotenv
  CORS_ALLOW_ORIGIN=https://llm.example.org;https://andkuc.github.io;http://localhost:5173
  ```
- **Local Ollama:** Set `OLLAMA_ORIGINS=https://andkuc.github.io,http://localhost:5173`.
- **Reverse proxy in front of the LLM:** Return `Access-Control-Allow-Origin`, `Access-Control-Allow-Methods: GET, POST, OPTIONS`, `Access-Control-Allow-Headers: Authorization, Content-Type`, return HTTP `204` on `OPTIONS` without auth, and disable response buffering for `/chat/completions`. *(Do not set CORS headers in both the proxy and Open WebUI at the same time — duplicate headers are rejected by browsers.)*

---

## 7. Updates & Post-Deployment Smoke Test

### Keeping `dist/` Up to Date
Rebuild from a tagged release (or pull a release artifact) and atomically swap `/srv/kcomp/dist/`. Because no server-side application state lives in `dist/`, updates take seconds with zero downtime.

### 2-Minute Smoke Test
1. **HTTPS & Hardware:** Open the hosted URL in Chrome/Edge → verify the padlock icon is valid and the **Device** workspace shows Web Serial as supported.
2. **Same-Origin Proxy:** Open **Project → Settings → AI Assistant**, add `/ai-api/<provider>` (or click your `?ai=...` link), paste a **student** access token, and click **Test** → should report **Online** with discovered model IDs and zero CORS errors in DevTools.
3. **Streaming & Abort:** Send a question in the Side-Drawer → verify text streams incrementally (not all at once after 15 s) and **Stop** cancels immediately.
4. **Whitelist Enforcement:** Request `https://kcomp.example.org/ai-api/local-llm/admin` → must return **HTTP 404**.
5. **Clean-Eject Verification:** Confirm that disabling the AI Assistant toggle (or clearing profiles) removes the topbar button completely while keeping all hardware, codegen, and flashing features working.
