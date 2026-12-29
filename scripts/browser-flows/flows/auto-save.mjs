// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Auto-Save and a reload: what somebody built is there again, and nothing comes back that was thrown away.
import assert from 'node:assert/strict';
import { expectSame } from '../expect.mjs';

export default {
  id: 'auto-save',
  async run({ open, step }) {
    const app = await open();
    const { user } = app;
    let built;

    await step('an empty project leaves nothing behind', async () => {
      assert.equal(await app.project(), null);
    });

    await step('name, modules, a moved card, a resistor with a wire: all of it is saved', async () => {
      await app.nameProject('Weather');
      await app.addModule('bmp280');
      await app.addModule('sg90-180');
      await app.fit();
      const { at } = await app.cardOf('bmp280');
      await user.drag(at, { x: at.x + 50, y: at.y + 60 });
      await app.addResistor();
      await app.fit();
      await user.click('#masterSvg [data-circuit-pin]');
      await user.click('#masterSvg .kcomp-pin-hit[data-pin="D8"]');
      built = await app.project();
      const [{ modules, circuit }] = built.nodes;
      assert.equal(built.name, 'Weather');
      expectSame(modules.map((m) => [m.compId, m.position !== null]), [['bmp280', true], ['sg90-180', false]]);
      assert.equal(Object.values(circuit.parts[0].pinNets).filter(Boolean).length, 1);
    });

    await step('after a reload it is the same project, on the canvas too', async () => {
      await app.reload();
      expectSame(await app.project(), built);
      expectSame(
        { cards: await app.count('#componentsLayer .comp-card-svg'), parts: await app.count('#masterSvg [data-circuit-card]') },
        { cards: 2, parts: 1 }
      );
      assert.equal(await app.page.call(() => document.getElementById('projectNameInput').value), 'Weather');
    });

    await step('a reload is no step to undo', async () => {
      expectSame(await app.history(), { undo: false, redo: false });
    });

    await step('the project goes on from there: an edit and its undo', async () => {
      await app.addModule('joystick-2axis');
      assert.equal((await app.design()).modules.length, 3);
      await app.undo();
      expectSame(await app.project(), built);
    });

    await step('"New design" removes the draft, a reload does not bring it back', async () => {
      await app.choose('#btnProjectMenu', '#btnNewDesign');
      assert.equal(await app.project(), null);
      await app.reload();
      assert.equal(await app.project(), null);
      assert.equal(await app.count('#componentsLayer .comp-card-svg'), 0);
    });
  }
};
