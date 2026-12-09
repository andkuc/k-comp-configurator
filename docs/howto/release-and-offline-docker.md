# How To: Verify, Build Docker Compile Service & Run Offline

Use this guide for day-to-day local development, pre-release checks, building the local Docker compile service, and running in an offline or classroom environment.

> See [`../SELF_HOSTING.md`](../SELF_HOSTING.md) for reverse-proxy, TLS, and classroom server deployment details.

## 1. Local Environment Health Check

Check Node version, Docker availability, and local compile-service reachability:

```bash
npm run doctor
```

## 2. Run Full CI Verification Gate

Run before every commit or release:

```bash
npm run check
```

What it verifies:
- `npm run check:arch` — strict layer boundaries, acyclic runtime DAG, 100% SPDX headers, global `strict: true`, 100% DOM-free headless core, LOC ratchet.
- `npm run test:all` — all Vitest frontend suites + Node 22 compile-service tests + CLI script tests.
- `npm run build` — strict TypeScript check (`tsc --noEmit`) + production Vite bundle (`dist/`).

## 3. Start Local Development

- **Serverless frontend only (zero Docker needed):**
  ```bash
  npm run dev
  ```
- **Frontend + local Docker compile service together:**
  ```bash
  npm run dev:full
  ```

## 4. Build & Manage Local Docker Compile Service

Docker images are always built **locally** (no public GHCR publishing):

- **AVR only (fast, lightweight build):**
  ```bash
  npm run compiler:avr
  ```
- **Full build (AVR + ESP32-S3):**
  ```bash
  npm run compiler:build
  ```
- **Start / inspect logs / stop:**
  ```bash
  npm run compiler:up
  npm run compiler:logs
  npm run compiler:down
  ```

## 5. Static Hosting vs. 100% Offline Classroom Bundle

- **Static hosting (GitHub Pages or any static web server):** Deploy `dist/` from `npm run build`. Hardware workbench, pin solver, code generation, lab sheets, Web Serial monitor, plotter/FFT, local `.hex`/`.bin` flashing, and MicroPython Raw-REPL work 100% serverless.
- **Classroom / Home 100% Offline Setup:** Run the static `dist/` bundle alongside the prebuilt local Docker compile service (`server/compile-service/`). The app makes **zero external network requests** at runtime (`docs-discovery.ts` was retired in `#44`; PDF links are derived deterministically from `DriverPack` `docRef.pdfPath` / local metadata).

---

> **Planned Additions (`#47`, `#48`):** Declarative `toolchains[]` in generated `boards.json` will allow selecting toolchain groups (e.g., `avr,tiny,esp32`) without editing `Dockerfile`, and `npm run verify:compile-smoke` will compile one golden sketch + `@KTEST` per board as a pre-release smoke check.
