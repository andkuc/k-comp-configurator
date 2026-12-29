// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The Shield belongs to the project: drag, undo, another package, leaving the tab right after a move, a reload.
import assert from 'node:assert/strict';
import { expectChanged, expectSame } from '../expect.mjs';

const packageOf = ({ circuit, shield }) => ({ circuit: circuit.parts[0], shield: resistor(shield).footprintId });
const resistor = (shield) => shield.parts.find((p) => p.refDes === 'R1');

export default {
  id: 'shield',
  async run({ open, step }) {
    const app = await open();
    const { user } = app;
    const r1 = async () => resistor((await app.design()).shield);
    let modules;

    await step('the first visit puts the resistor of the circuit on the Shield', async () => {
      await app.addModule('bmp280');
      await app.addResistor();
      ({ modules } = await app.design());
      await app.openWorkspace('shield');
      assert.ok(await r1(), 'no R1 in the project');
    });

    await step('nobody touches it: nothing is drawn and nothing is saved', async () => {
      const work = await app.workAtRest(1500);
      expectSame(work, { drawings: 0, saves: 0 });
    });

    await step('dragged with the mouse, ↶ puts it back, ↷ moves it again', async () => {
      const before = await r1();
      const at = await app.onShield(before);
      await user.pull(at, { x: at.x + 90, y: at.y + 60 });
      expectSame(await r1(), before);
      await user.drop();
      const after = await r1();
      assert.ok(after.xUm > before.xUm && after.yUm !== before.yUm, `moved from ${before.xUm}, ${before.yUm} to ${after.xUm}, ${after.yUm}`);
      await app.undo();
      expectSame(await r1(), before);
      await app.redo();
      expectSame(await r1(), after);
      await user.press('z', { ctrl: true });
      expectSame(await r1(), before);
    });

    await step('another package is one step in the Shield and in the circuit', async () => {
      const before = packageOf(await app.design());
      await user.click(await app.onShield(await r1()));
      await app.pickNext('[data-change-pkg]');
      const after = packageOf(await app.design());
      assert.notEqual(after.shield, before.shield);
      expectChanged(after.circuit, before.circuit, 'the package in the circuit');
      await app.undo();
      expectSame(packageOf(await app.design()), before);
      await app.redo();
      expectSame(packageOf(await app.design()), after);
    });

    let kept;
    await step('off to Hardware right after a move: the move is saved, the modules are what they were', async () => {
      const before = await r1();
      const at = await app.onShield(before);
      const tab = await user.spot('[data-ws-id="hardware"]');
      await user.pull(at, { x: at.x - 60, y: at.y + 70 });
      await user.dropAndClickAtOnce(tab);
      kept = await app.project();
      assert.notEqual((await r1()).xUm, before.xUm);
      expectSame((await app.design()).modules, modules);
    });

    await step('undo in Hardware takes back the resistor, redo brings it back to its place on the Shield', async () => {
      await app.undo();
      assert.equal((await app.design()).circuit?.parts.length ?? 0, 0);
      await app.redo();
      expectSame(await app.project(), kept);
    });

    await step('after a reload, and with the Shield open again, nothing has changed', async () => {
      await app.reload();
      expectSame(await app.project(), kept);
      await app.openWorkspace('shield');
      expectSame(await app.project(), kept);
    });
  }
};
