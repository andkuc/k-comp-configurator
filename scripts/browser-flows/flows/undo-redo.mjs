// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Undo and redo: every edit is one step, all the way back and forth, with the buttons, the keys and the message.
import assert from 'node:assert/strict';
import { expectChanged, expectSame } from '../expect.mjs';

const EDITS = {
  'a module': (app) => app.addModule('bmp280'),
  'a second module': (app) => app.addModule('joystick-2axis'),
  'a card that moved': async (app) => {
    await app.fit();
    const { at } = await app.cardOf('bmp280');
    await app.user.drag(at, { x: at.x + 40, y: at.y + 60 });
  },
  'a card that turned': async (app) => {
    await app.selectModule('joystick-2axis');
    await app.user.press('r');
    await app.user.press('Escape');
  },
  'a LED of the board switched on': (app) => app.user.click('[data-ob-toggle="onboard_led"]'),
  'a resistor': (app) => app.addResistor(),
  'a wire from the resistor to D8': async (app) => {
    await app.fit();
    await app.user.click('#masterSvg [data-circuit-pin]');
    await app.user.click('#masterSvg .kcomp-pin-hit[data-pin="D8"]');
  },
  'power over the breadboard': (app) => app.choose('#btnHudOptions', '#btnPowerRailMode')
};

export default {
  id: 'undo-redo',
  async run({ open, step }) {
    const app = await open();
    const { user } = app;
    const states = [await app.project()];

    await step('at the start there is nothing to undo', async () => {
      expectSame(await app.history(), { undo: false, redo: false });
    });

    for (const [name, edit] of Object.entries(EDITS)) {
      await step(`an edit: ${name}`, async () => {
        await edit(app);
        const now = await app.project();
        expectChanged(now, states.at(-1), 'the project');
        states.push(now);
      });
    }

    await step('↶ takes back one edit after the other, down to the start', async () => {
      for (const state of states.slice(0, -1).reverse()) {
        await app.undo();
        expectSame(await app.project(), state);
      }
      expectSame(await app.history(), { undo: false, redo: true });
    });

    await step('↷ brings back one edit after the other, up to the last', async () => {
      for (const state of states.slice(1)) {
        await app.redo();
        expectSame(await app.project(), state);
      }
      expectSame(await app.history(), { undo: true, redo: false });
    });

    await step('Ctrl+Z and Ctrl+Y do the same', async () => {
      await user.press('z', { ctrl: true });
      expectSame(await app.project(), states.at(-2));
      await user.press('y', { ctrl: true });
      expectSame(await app.project(), states.at(-1));
    });

    await step('a click that only selects is no step', async () => {
      await app.undo();
      await app.selectModule('bmp280');
      expectSame(await app.selection(), ['module']);
      expectSame(await app.history(), { undo: true, redo: true });
      await app.redo();
    });

    await step('Delete, then "Undo" in the message', async () => {
      await app.selectModule('bmp280');
      await user.press('Delete');
      assert.equal(await app.module('bmp280'), null);
      await user.click('#statusToast .toast-action-btn');
      expectSame(await app.project(), states.at(-1));
    });

    await step('undo leaves the name and the grid setting alone', async () => {
      await app.nameProject('Weather');
      await app.choose('#btnHudOptions', '#btnSnapGrid');
      await app.undo();
      const { name, uiPrefs, nodes } = await app.project();
      expectSame({ name, grid: uiPrefs.snapToGrid }, { name: 'Weather', grid: false });
      expectSame(nodes, states.at(-2).nodes);
    });
  }
};
