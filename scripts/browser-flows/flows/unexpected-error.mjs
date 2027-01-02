// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What nobody expected (#213): an error in the app, a language or another part that does not load and a start that fails. The box
// says so, the project stays, and work goes on.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waitFor } from '../../browser/page.mjs';
import { expectSame } from '../expect.mjs';

const WAIT_MS = 15000;
const NOT_LOADED = /ERR_BLOCKED_BY_CLIENT|Failed to fetch/;
const ALBANIAN = '*chunk-i18n-sq*';

/** An error in a timer, where no code is around it. */
const breakSomething = (message) => { setTimeout(() => { throw new Error(message); }); };

export default {
  id: 'unexpected-error',
  async run({ open, step }) {
    const folder = mkdtempSync(join(tmpdir(), 'kcomp-error-'));
    try {
      const app = await open();
      const { user } = app;
      const untilBox = () => waitFor(app.page, `!document.getElementById('errorBox').classList.contains('hidden')`, WAIT_MS, 'the box');
      const pickLanguage = async (code) => {
        await user.click('#btnLangMenu');
        await user.click(`[data-lang="${code}"]`);
      };
      const untilLanguage = (code) => waitFor(app.page, `document.documentElement.lang === '${code}'`, WAIT_MS, `the language ${code}`);
      let built;

      await step('without an error there is no box', async () => {
        await app.nameProject('Weather');
        await app.addModule('bmp280');
        built = await app.project();
        assert.equal(await app.errorBox(), null);
      });

      await step('an error opens it: the draft is safe, and the report holds nothing of the project', async () => {
        await app.page.call(breakSomething, 'made by the flow');
        await untilBox();
        app.expectReported(/made by the flow/);
        const { title, text, report } = await app.errorBox();
        assert.equal(title, 'Something went wrong');
        assert.match(text, /Your draft is stored in this browser\.$/);
        assert.match(report, /^K-Comp Configurator .+\n[^]*\nError: made by the flow/);
        assert.doesNotMatch(report, /weather|bmp280/i);
      });

      await step('its button saves the project, and the work goes on beside it', async () => {
        await app.page.call(() => { delete Window.prototype.showSaveFilePicker; delete window.showSaveFilePicker; });
        const file = await app.page.fileSavedBy(() => user.click('#btnErrorSave'), folder);
        assert.equal(JSON.parse(readFileSync(file, 'utf-8')).name, 'Weather');
        await app.addModule('sg90-180');
        assert.equal((await app.design()).modules.length, 2);
        await app.undo();
        expectSame(await app.project(), built);
      });

      await step('once closed it does not come back for the same error', async () => {
        await user.click('#btnErrorClose');
        await app.page.call(breakSomething, 'made by the flow');
        await app.untilIdle();
        app.expectReported(/made by the flow/);
        assert.equal(await app.errorBox(), null);
      });

      await step('a language that does not load is told, and the next click gets it', async () => {
        await app.loseFiles([ALBANIAN]);
        await pickLanguage('sq');
        await untilBox();
        app.expectReported(NOT_LOADED);
        assert.equal((await app.errorBox()).title, 'A part of the app did not load');
        await user.click('#btnErrorClose');
        await app.loseFiles([]);
        await pickLanguage('sq');
        await untilLanguage('sq');
        assert.equal(await app.errorBox(), null);
      });

      await step('without its language the app starts in English and says so, and the next start has it again', async () => {
        await app.loseFiles([ALBANIAN]);
        await app.reload();
        app.expectReported(NOT_LOADED);
        const { title, report } = await app.errorBox();
        assert.equal(title, 'A part of the app did not load');
        assert.equal(report.split('\n\n').length, 2, `one error and nothing else:\n${report}`);
        await untilLanguage('en');
        expectSame(await app.project(), built);
        await app.loseFiles([]);
        await app.reload();
        await untilLanguage('sq');
        assert.equal(await app.errorBox(), null);
        await pickLanguage('en');
        await untilLanguage('en');
      });

      await step('a part that does not load is told, and the next click gets it', async () => {
        await user.click('[data-tab="tabCode"]');
        await app.loseFiles(['*block-guide*']);
        await user.click('#btnToggleBlocksDrawer');
        await untilBox();
        app.expectReported(NOT_LOADED);
        assert.equal((await app.errorBox()).title, 'A part of the app did not load');
        await app.loseFiles([]);
        await user.click('#btnToggleBlocksDrawer');
        await waitFor(app.page, `!document.getElementById('blockInfoModal').classList.contains('hidden')`, WAIT_MS, 'the guide');
      });

      await step('a start that fails says so and leaves the draft alone', async () => {
        await app.loseFiles(['*board*.svg*']);
        await app.page.navigate(await app.page.call(() => location.origin + location.pathname));
        await untilBox();
        app.expectReported(/ERR_BLOCKED_BY_CLIENT|Failed to fetch/);
        const { title, text } = await app.errorBox();
        assert.equal(title, 'The app did not start properly');
        assert.match(text, /Your draft is stored in this browser\.$/);
        expectSame(await app.project(), built);
      });

      await step('there is a start without the draft, and the draft is there again afterwards', async () => {
        await app.loseFiles([]);
        await user.click('#btnErrorNoDraft');
        await waitFor(app.page, `location.search === '?autosave=0' && document.querySelector('#catalogList .cat-item')`, WAIT_MS, 'the empty project');
        await app.untilStarted();
        assert.equal(await app.count('#componentsLayer .comp-card-svg'), 0);
        assert.equal(await app.errorBox(), null);
        await app.reload();
        assert.equal(await app.count('#componentsLayer .comp-card-svg'), 1);
        expectSame(await app.project(), built);
      });
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }
};
