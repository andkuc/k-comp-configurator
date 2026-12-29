// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The Content-Security-Policy of the page (#211) stops a script that got into it, and nothing the app needs: a server at another
// address, the 3D view, printing the paper template, and the iBOM, which is a page with a policy of its own.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { waitFor } from '../../browser/page.mjs';

const STOPPED = /Content Security Policy/;

/** Every way of a script from markup into a page. Runs in the page and returns what ran. */
async function tryToRunScripts() {
  const ran = [];
  window.ran = (way) => ran.push(way);
  const place = document.body.appendChild(document.createElement('div'));
  place.innerHTML = `<img src="data:," onerror="ran('handler')"><a href="javascript:ran('address')">x</a>`;
  place.querySelector('a').click();
  place.appendChild(document.createElement('script')).textContent = "ran('element')";
  await new Promise((done) => setTimeout(done, 200));
  // In a timer, because the DevTools allow it while they run this function
  await new Promise((done) => setTimeout(() => {
    try { window.eval("ran('eval')"); } catch (_) { /* what the policy should do */ }
    done();
  }));
  place.remove();
  return ran;
}

/** Whether the canvas shows more than one color. Read right after it is drawn, a 3D canvas forgets its picture. */
function showsPicture(selector) {
  return new Promise((done) => requestAnimationFrame(() => {
    const small = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
    const pen = small.getContext('2d');
    pen.drawImage(document.querySelector(selector), 0, 0, 64, 64);
    done(new Set(new Uint32Array(pen.getImageData(0, 0, 64, 64).data.buffer)).size > 1);
  }));
}

/** Counts instead of opening the dialog of the operating system. */
const countPrints = () => { window.prints = 0; window.print = () => { window.prints++; }; };

/** A server like the compile service: another address than the app, which it lets ask. */
async function startOtherServer() {
  const server = createServer((_req, res) => res.writeHead(200, { 'Access-Control-Allow-Origin': '*' }).end('here'));
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { address: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() };
}

export default {
  id: 'policy',
  async run({ open, step }) {
    const folder = mkdtempSync(join(tmpdir(), 'kcomp-policy-'));
    const other = await startOtherServer();
    try {
      const app = await open();
      const { user } = app;

      await step('a script that got into the page does not run, and the browser says so', async () => {
        assert.deepEqual(await app.page.call(tryToRunScripts), []);
        assert.ok(app.errors.length >= 3, `${app.errors.length} reported`);
        app.expectReported(STOPPED);
      });

      await step('a server at another address answers', async () => {
        assert.equal(await app.page.call(async (address) => (await fetch(address)).text(), other.address), 'here');
      });

      await step('the 3D view of the Shield is drawn', async () => {
        await app.addModule('bmp280');
        await app.addResistor();
        await app.openWorkspace('shield');
        await user.click('[data-view-mode="3d"]');
        await waitFor(app.page, `document.querySelector('.shield-3d-canvas')`, 30000, 'the 3D view');
        await app.untilIdle(60000);
        assert.ok(await app.page.call(showsPicture, '.shield-3d-canvas'), 'one color only');
        await user.click('[data-view-mode="2d"]');
      });

      await step('the paper template opens in a window of its own, and its button prints it', async () => {
        await user.click('[data-shield-phase="fabricate"]');
        const sheet = await app.windowOpenedBy(() => user.click('.shield-fab-card [data-shield-export="paper-print"]'));
        await waitFor(sheet.page, `document.querySelector('.sheet svg')`, 5000, 'the sheet');
        await sheet.page.call(countPrints);
        await sheet.user.click('#print');
        assert.equal(await sheet.page.call(() => window.prints), 1);
        assert.deepEqual(await sheet.page.call(tryToRunScripts), []);
        app.expectReported(STOPPED);
        sheet.page.close();
      });

      await step('the saved iBOM runs its own script and no other', async () => {
        const file = await app.page.fileSavedBy(() => user.click('[data-shield-export="ibom"]'), folder);
        await app.page.navigate(pathToFileURL(file).href);
        const progress = () => app.page.call(() => document.getElementById('prog').textContent);
        assert.match(await progress(), /^0 \/ \d+ groups soldered$/);
        await user.click('.ib-chk');
        assert.match(await progress(), /^1 \/ /);
        await app.page.call(countPrints);
        await user.click('#print');
        assert.equal(await app.page.call(() => window.prints), 1);
        assert.deepEqual(await app.page.call(tryToRunScripts), []);
        app.expectReported(STOPPED);
      });
    } finally {
      other.close();
      rmSync(folder, { recursive: true, force: true });
    }
  }
};
