# Third-Party Licenses & Notices

**K-Comp Configurator** itself (frontend source code under `src/`, modular board packages under `src/boards/`, external module specs, guides, and vector graphics under `catalog/` and `public/assets/`, CLI scripts under `scripts/`, and the zero-dependency HTTP service wrapper under `server/compile-service/*.mjs`) is copyright (c) 2025–2026 **Andreas Kucher** and licensed under **PolyForm-Noncommercial-1.0.0** (see [LICENSE](LICENSE) and [NOTICE](NOTICE)).

This repository does **not** redistribute compiled third-party toolchains or prebuilt container images. All third-party open-source libraries bundled on demand in the frontend, used for development/testing, or fetched locally by users are documented below under their own respective licenses (and remain governed solely by those licenses — **not** by PolyForm-Noncommercial-1.0.0).

---

## 1. Frontend Runtime Dependencies (Lazy-Loaded On Demand)

Every runtime third-party dependency is strictly code-split into its own lazy-loaded Vite chunk so the core Hardware Workbench loads with **0 KB** of third-party runtime overhead.

### 1.1 Direct Runtime Dependencies

| Package | Version | License | Lazy Chunk / Scope | Copyright / Upstream |
| :--- | :--- | :--- | :--- | :--- |
| `esptool-js` | `^0.5.0` (`0.5.7`) | **Apache-2.0** | `chunk-esptool` — ESP32-S3 Web Serial flashing | Copyright (c) Espressif Systems (Shanghai) Co., Ltd. — https://github.com/espressif/esptool-js |
| `clipper2-ts` | `^3.0.0` (`3.0.0`) | **BSL-1.0** | `chunk-shield-clipper` — Shield PCB integer copper pours, thermal reliefs & isolation | Copyright (c) Angus Johnson (Clipper2) / Jeremy Tribby (TypeScript port) — https://github.com/countertype/clipper2-ts |
| `three` | `^0.187.0` (`0.187.0`) | **MIT** | `chunk-shield-3d` — Interactive WebGL 3D Shield PCB viewer (`src/workspaces/views/shield/viewer3d/`) | Copyright © 2010–2026 three.js authors — https://github.com/mrdoob/three.js |

### 1.2 Transitive Runtime Dependencies (Bundled Inside `chunk-esptool`)

The following permissive libraries are pulled in transitively by `esptool-js` and bundled into `chunk-esptool`:

| Package | Version | License | Copyright / Upstream |
| :--- | :--- | :--- | :--- |
| `pako` | `2.2.0` | **MIT** and **Zlib** | Copyright (C) 2014–2017 Vitaly Puzrin and Andrei Tuputcyn (MIT); zlib portions Copyright (C) 1995–2013 Jean-loup Gailly and Mark Adler (Zlib) — https://github.com/nodeca/pako |
| `atob-lite` | `2.0.0` | **MIT** | Copyright (c) Hugh Kennedy — https://github.com/hughsk/atob-lite |
| `tslib` | `2.9.1` | **0BSD** | Copyright (c) Microsoft Corporation — https://github.com/Microsoft/tslib |

---

## 2. Optional Local Compile Container (`server/compile-service/Dockerfile`)

`server/compile-service/` itself uses **zero external npm dependencies** (Node.js 22 built-ins only). When a user builds the optional compile container locally (`npm run compiler:avr` or `npm run compiler:build`), Docker downloads upstream open-source toolchains and board cores directly from their respective maintainers onto the user's own machine:

| Component | Upstream License | Source / Maintainer |
| :--- | :--- | :--- |
| `node:22-bookworm-slim` (Debian / Node.js) | MIT / GPL / LGPL (per Debian package) | Debian Project & OpenJS Foundation |
| `arduino-cli` | **GPL-3.0-only** | Arduino S.r.l. — https://github.com/arduino/arduino-cli |
| `arduino:avr` Core & `avr-gcc` | **LGPL-2.1-or-later** / **GPL-3.0** (with GCC Runtime Library Exception) | Arduino S.r.l. & GNU Project |
| `ATTinyCore` (`TinyArcBuddy` ATtiny85 board support) | **LGPL-2.1-or-later** | Spence Konde (DrAzzy) — https://github.com/SpenceKonde/ATTinyCore |
| `esp32:esp32` Core & `xtensa-gcc` | **LGPL-2.1-or-later** / **Apache-2.0** / **GPL-3.0** (with GCC Runtime Library Exception) | Espressif Systems — https://github.com/espressif/arduino-esp32 |
| MicroPython ESP32-S3 Firmware *(optional local cache)* | **MIT** (MicroPython) / **Apache-2.0** (ESP-IDF) | MicroPython Project & Espressif Systems — https://micropython.org/download/ESP32_GENERIC_S3/ |
| `caddy:2-alpine` *(optional prod compose)* | **Apache-2.0** | Caddy Server — https://github.com/caddyserver/caddy |

> **Important for Self-Hosting / Redistribution:** Building the container locally for personal or internal educational use downloads upstream components directly to your host. If you ever redistribute a built container image publicly, you are responsible for complying with all upstream license obligations (including GPL-3.0 source availability requirements).

---

## 3. Development & Build Tooling (Not Bundled at Runtime)

The following `devDependencies` are used solely during local development, static typechecking, unit testing, and production bundling (`dist/` does not bundle them):

| Package | Version | License | Purpose |
| :--- | :--- | :--- | :--- |
| `typescript` | `^5.7.3` | **Apache-2.0** | Strict TypeScript compiler (`tsc --noEmit`) |
| `vite` | `^6.4.4` | **MIT** | Dev server & production bundler |
| `vitest` | `^5.1.1` | **MIT** | Deterministic frontend unit test runner |
| `jsdom` | `^25.0.1` | **MIT** | Headless DOM environment for Vitest |
| `@types/three` | `^0.187.0` | **MIT** | TypeScript declarations for `three` |
| `@types/node` | `^22.10.2` | **MIT** | TypeScript declarations for Node.js 22 |

---

## 4. Verbatim License Notices for Bundled Runtime Dependencies

This file is copied verbatim into `dist/THIRD_PARTY_LICENSES.md` on every production build and linked directly from the in-app **About** dialog.

### 4.1 `three` — The MIT License

```text
The MIT License

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

### 4.2 `clipper2-ts` — Boost Software License 1.0 (`BSL-1.0`)

```text
Boost Software License - Version 1.0 - August 17th, 2003

Permission is hereby granted, free of charge, to any person or organization
obtaining a copy of the software and accompanying documentation covered by
this license (the "Software") to use, reproduce, display, distribute,
execute, and transmit the Software, and to prepare derivative works of the
Software, and to permit third-parties to whom the Software is furnished to
do so, all subject to the following:

The copyright notices in the Software and this entire statement, including
the above license grant, this restriction and the following disclaimer,
must be included in all copies of the Software, in whole or in part, and
all derivative works of the Software, unless such copies or derivative
works are solely in the form of machine-executable object code generated by
a source language processor.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE, TITLE AND NON-INFRINGEMENT. IN NO EVENT
SHALL THE COPYRIGHT HOLDERS OR ANYONE DISTRIBUTING THE SOFTWARE BE LIABLE
FOR ANY DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT
OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE
USE OR OTHER DEALINGS IN THE SOFTWARE.
```

### 4.3 `esptool-js` — Apache License, Version 2.0 (`Apache-2.0`)

```text
Copyright (c) Espressif Systems (Shanghai) Co., Ltd.

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
```

*(Full Apache License 2.0 text: https://www.apache.org/licenses/LICENSE-2.0.txt — bundled unmodified from upstream `esptool-js`.)*

### 4.4 `pako` — MIT License & Zlib License

```text
(The MIT License)

Copyright (C) 2014-2017 by Vitaly Puzrin and Andrei Tuputcyn

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

```text
(The Zlib License — zlib port portions in pako)

Copyright (C) 1995-2013 Jean-loup Gailly and Mark Adler

This software is provided 'as-is', without any express or implied
warranty. In no event will the authors be held liable for any damages
arising from the use of this software.

Permission is granted to anyone to use this software for any purpose,
including commercial applications, and to alter it and redistribute it
freely, subject to the following restrictions:

1. The origin of this software must not be misrepresented; you must not
   claim that you wrote the original software. If you use this software
   in a product, an acknowledgment in the product documentation would be
   appreciated but is not required.
2. Altered source versions must be plainly marked as such, and must not be
   misrepresented as being the original software.
3. This notice may not be removed or altered from any source distribution.
```

### 4.5 `atob-lite` — MIT License

```text
Copyright (c) Hugh Kennedy

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

### 4.6 `tslib` — BSD Zero Clause License (`0BSD`)

```text
Copyright (c) Microsoft Corporation.

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY
AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM
LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR
OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
PERFORMANCE OF THIS SOFTWARE.
```

---

## 5. Trademark Notice

All third-party product names, logos, and trademarks mentioned in technical build recipes or documentation — including **Arduino®** (a registered trademark of Arduino S.r.l.), **ESP32™ / Espressif®** (trademarks of Espressif Systems), **MicroPython®** (a trademark of Damien George / MicroPython Project), **KiCad®** (a trademark of KiCad Services Corp.), and **Docker®** — are the property of their respective owners. K-Comp Configurator is an independent project and is not affiliated with, sponsored by, or endorsed by any of those organizations.
