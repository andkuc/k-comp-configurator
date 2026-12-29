// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Hardware UI mockup (parked, docs/HARDWARE_UI_CONCEPT.md §13.3): natural width of the tab bars at 100 % and 130 %
// (CSS zoom on the panel as a stand-in for --ui-font-scale 1.30). Needs the static states of render-static.mjs.
// Usage: node docs/mockups/hardware-ui/tools/measure-tabs.mjs [staticDir]
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { findChrome, launchChrome } from '../../../../scripts/browser/chrome.mjs';
import { CdpPage } from '../../../../scripts/browser/page.mjs';
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const DIR = process.argv[2] || join(ROOT, 'mobile-audit-report', 'hardware-ui-mockup');
for (const f of ['a-board-int', 'b-modules']) {
  if (!existsSync(join(DIR, f + '.html'))) { console.error('Missing ' + join(DIR, f + '.html') + ': run render-static.mjs first.'); process.exit(1); }
}
const chrome = await launchChrome(findChrome(null));
const page = await CdpPage.open(chrome.port);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  await page.send('Page.enable'); await page.send('Runtime.enable');
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  for (const f of ['a-board-int', 'b-modules']) {
    for (const z of [1, 1.3]) {
      await page.navigate(pathToFileURL(join(DIR, f + '.html')).href);
      await sleep(300);
      const r = await page.evaluate(`(() => {
        const st = document.createElement('style');
        st.textContent = '.tab,.stab{flex:0 0 auto !important} .tabs,.subseg{width:max-content !important} .panel{zoom:${z}}';
        document.head.appendChild(st);
        const w = (sel) => { const e = document.querySelector(sel); return e ? Math.round(e.getBoundingClientRect().width) : 0; };
        return 'tabs ' + w('.tabs') + ' px · subseg ' + w('.subseg') + ' px';
      })()`);
      console.log(f, 'zoom', z, '→', r, '(panel 340 px; subseg has 28 px margin)');
    }
  }
} finally { page.close(); await chrome.close().catch(() => {}); }
