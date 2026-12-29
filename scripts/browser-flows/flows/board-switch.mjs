// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Another board: the page shows it exactly as if the app had started with it, whatever was open before. With hardware on the
// board the app asks first, and undo brings everything back.
import assert from 'node:assert/strict';
import { expectSame } from '../expect.mjs';

const BOARDS = ['kcomp-v2', 'esp32-s3-devkit', 'tinyarcbuddy'];

/** The page of the board, with what the pointer reads on every part of it. The category somebody chose may stay: the first one. */
async function look(app) {
  await app.user.click('#categoryTabs .cat-btn');
  const page = await app.boardPage();
  const tips = [];
  for (const spot of await app.partsOfTheBoard()) {
    await app.user.hover(spot);
    tips.push(await app.tooltip());
  }
  return { ...page, tips };
}

export default {
  id: 'board-switch',
  async run({ open, step }) {
    const fresh = {};
    for (const board of BOARDS) {
      await step(`a fresh start with ${board}: every part of the board says its name`, async () => {
        const app = await open({ board });
        fresh[board] = await look(app);
        assert.equal(fresh[board].list, board);
        assert.ok(fresh[board].tips.length > 0 && fresh[board].tips.every(Boolean), `tooltips: ${fresh[board].tips.join(', ')}`);
        app.close();
      });
    }

    const app = await open({ board: 'tinyarcbuddy' });
    const looksFresh = async (board) => expectSame(await look(app), fresh[board]);

    await step('an empty project changes the board without a question', async () => {
      for (const board of ['esp32-s3-devkit', 'kcomp-v2']) {
        await app.pick('#boardSelect', board);
        await looksFresh(board);
      }
      expectSame(app.questions, []);
    });

    await step('undo and redo go through the boards', async () => {
      for (const board of ['esp32-s3-devkit', 'tinyarcbuddy']) {
        await app.undo();
        await looksFresh(board);
      }
      for (const board of ['esp32-s3-devkit', 'kcomp-v2']) {
        await app.redo();
        await looksFresh(board);
      }
    });

    let built;
    await step('with modules and a circuit the app asks, "no" keeps everything', async () => {
      await app.addModule('bmp280');
      await app.addResistor();
      built = await app.project();
      const questions = await app.answering(false, () => app.pick('#boardSelect', 'esp32-s3-devkit'));
      assert.equal(questions.length, 1);
      expectSame(await app.project(), built);
      assert.equal((await app.boardPage()).list, 'kcomp-v2');
    });

    await step('"yes" gives an empty board that looks like after a fresh start', async () => {
      const questions = await app.answering(true, () => app.pick('#boardSelect', 'esp32-s3-devkit'));
      assert.equal(questions.length, 1);
      assert.equal(await app.project(), null);
      assert.equal(await app.count('#componentsLayer .comp-card-svg, #masterSvg [data-circuit-card]'), 0);
      await looksFresh('esp32-s3-devkit');
    });

    await step('undo brings back board, module and circuit', async () => {
      await app.undo();
      expectSame(await app.project(), built);
      assert.equal((await app.boardPage()).list, 'kcomp-v2');
    });
  }
};
