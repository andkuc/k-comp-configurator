// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// One selection on the canvas: a module, a part of the circuit or a wire. The next click replaces it, and the keys mean what is
// selected and nothing else.
import assert from 'node:assert/strict';
import { expectSame } from '../expect.mjs';

const KINDS = ['module', 'part', 'wire'];

export default {
  id: 'one-selection',
  async run({ open, step }) {
    const app = await open();
    const { user } = app;
    const click = {
      module: async () => user.click((await app.cardOf('bmp280')).at),
      part: async () => user.click(await app.part()),
      wire: async () => user.click(await app.wire()),
      nothing: async () => user.click(await app.emptySpot())
    };
    let full;

    await step('a module, a resistor and a wire from it to D8', async () => {
      await app.addModule('bmp280');
      await app.addResistor();
      await app.fit();
      await user.click('#masterSvg [data-circuit-pin]');
      await user.click('#masterSvg .kcomp-pin-hit[data-pin="D8"]');
      await app.fit();
      await click.nothing();
      full = await app.design();
      expectSame(await app.selection(), []);
      assert.equal(Object.values(full.circuit.parts[0].pinNets).filter(Boolean).length, 1);
    });

    for (const first of KINDS) {
      for (const second of KINDS.filter((k) => k !== first)) {
        await step(`the ${second} after the ${first}: only the ${second} is selected`, async () => {
          await click[first]();
          expectSame(await app.selection(), [first]);
          await click[second]();
          expectSame(await app.selection(), [second]);
          await click.nothing();
          expectSame(await app.selection(), []);
        });
      }
    }

    await step('Escape clears the selection', async () => {
      await click.wire();
      await user.press('Escape');
      expectSame(await app.selection(), []);
    });

    await step('Delete takes the wire that was selected last, a second Delete finds nothing', async () => {
      await click.module();
      await click.wire();
      await user.press('Delete');
      const without = await app.design();
      expectSame(without.modules, full.modules);
      assert.equal(without.circuit.parts.length, 1);
      assert.equal(Object.values(without.circuit.parts[0].pinNets).filter(Boolean).length, 0);
      await user.press('Delete');
      expectSame(await app.design(), without);
      await app.undo();
      expectSame(await app.design(), full);
    });

    await step('R turns the part and not the module', async () => {
      await click.module();
      await click.part();
      await user.press('r');
      const { circuit, modules } = await app.design();
      assert.equal(circuit.parts[0].rotation, ((full.circuit.parts[0].rotation ?? 0) + 90) % 360);
      expectSame(modules, full.modules);
      await app.undo();
    });

    await step('Delete takes the part, nothing is selected afterwards', async () => {
      await click.nothing();
      await click.part();
      await user.press('Delete');
      assert.equal((await app.design()).circuit?.parts.length ?? 0, 0);
      expectSame(await app.selection(), []);
      await user.press('Backspace');
      expectSame((await app.design()).modules, full.modules);
      await app.undo();
      expectSame(await app.design(), full);
    });

    await step('a double click on a wire that was dragged gives it back to the app', async () => {
      const hasOwnWay = async () => JSON.stringify((await app.design()).circuit).includes('aypoints');
      const { at, axis } = await app.longestWireSegment('#circuitWiresLayer');
      const to = axis === 'h' ? { x: at.x, y: at.y + 30 } : { x: at.x + 30, y: at.y };
      await user.drag(at, to);
      assert.equal(await hasOwnWay(), true);
      await user.doubleClick(to);
      assert.equal(await hasOwnWay(), false);
      assert.equal((await app.design()).circuit.parts.length, 1);
    });
  }
};
