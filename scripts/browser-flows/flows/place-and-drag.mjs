// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Placing and dragging with a real mouse. While the button is down nothing may be saved: Escape or a lost pointer still gives
// everything back. After the release it is exactly one step.
import assert from 'node:assert/strict';
import { expectChanged, expectSame } from '../expect.mjs';

/** The canvas snaps to this grid. */
const GRID = 12;

const moved = (at, dx, dy) => ({ x: at.x + dx, y: at.y + dy });

export default {
  id: 'place-and-drag',
  async run({ open, step }) {
    const app = await open();
    const { user } = app;

    await step('a module from the catalog lies where the canvas was clicked', async () => {
      await user.click('.cat-item[data-add="bmp280"]');
      const spot = await app.emptySpot();
      const clicked = await app.inDrawing(spot);
      await user.click(spot);
      const { position } = (await app.module('bmp280')) ?? {};
      assert.ok(position, 'the module has no place of its own');
      const off = Math.max(Math.abs(position.x + position.w / 2 - clicked.x), Math.abs(position.y + position.h / 2 - clicked.y));
      assert.ok(off <= GRID, `the middle of the card is ${off.toFixed(1)} away from the click`);
    });

    await step('Escape puts a chosen module back into the catalog', async () => {
      const before = await app.project();
      await user.click('.cat-item[data-add="joystick-2axis"]');
      await user.hover(await app.emptySpot());
      await user.press('Escape');
      expectSame(await app.project(), before);
    });

    await step('Shift and a click: the app finds a place itself', async () => {
      await app.addModule('joystick-2axis');
      assert.equal((await app.module('joystick-2axis')).position, null);
      await app.fit();
    });

    await step('a card that is being dragged is not saved yet, after the release it is one step', async () => {
      const before = await app.project();
      const { at } = await app.cardOf('joystick-2axis');
      await user.pull(at, moved(at, 40, 60));
      expectSame(await app.project(), before);
      await user.drop();
      const { position } = await app.module('joystick-2axis');
      assert.ok(position, 'the module has no place of its own');
      await app.undo();
      expectSame(await app.project(), before);
      await app.redo();
      expectSame((await app.module('joystick-2axis')).position, position);
    });

    await step('a card the app has placed, dragged back to its place without the grid: nothing has changed', async () => {
      await app.undo();
      const before = await app.project();
      assert.equal((await app.module('joystick-2axis')).position, null);
      const { at } = await app.cardOf('joystick-2axis');
      await user.pull(at, moved(at, 50, 30), { alt: true });
      await user.pullOn(at);
      await user.drop();
      expectSame(await app.project(), before);
    });

    await step('the knob above a selected card turns the module', async () => {
      const { id, at } = await app.selectModule('joystick-2axis');
      const knob = await user.spot(`.comp-card-svg[data-inst-id="${id}"] .rot-knob`);
      await user.drag(knob, moved(at, 120, 10));
      assert.notEqual((await app.module('joystick-2axis')).rotation, 0);
      await app.undo();
      assert.equal((await app.module('joystick-2axis')).rotation, 0);
    });

    await step('a wire keeps the way it was dragged to', async () => {
      const ways = async () => (await app.design()).modules.flatMap((m) => Object.keys(m.wireWaypoints ?? {})).length;
      const { at, axis } = await app.longestWireSegment();
      await user.drag(at, axis === 'h' ? moved(at, 0, 36) : moved(at, 36, 0));
      assert.equal(await ways(), 1);
      await app.undo();
      assert.equal(await ways(), 0);
    });

    await step('the end of a wire goes to another free pin that lights up', async () => {
      const before = await app.design();
      const end = await user.spot('#handlesLayer .wire-drag-handle');
      await user.pull(end, moved(end, 6, 6));
      const pins = await app.pinsThatLightUp();
      assert.ok(pins.length > 0, 'no free pin lights up');
      const far = (p) => Math.hypot(p.x - end.x, p.y - end.y);
      await user.pullOn(pins.reduce((a, b) => (far(b) > far(a) ? b : a)));
      await user.drop();
      expectChanged((await app.design()).modules, before.modules, 'the pins of the modules');
      await app.undo();
      expectSame(await app.design(), before);
    });

    await step('a part of the circuit can be dragged, too', async () => {
      await app.addResistor();
      await app.fit();
      const before = await app.design();
      const at = await app.part();
      await user.drag(at, moved(at, 40, 40));
      expectChanged((await app.design()).circuit.parts[0].workbenchPos, before.circuit.parts[0].workbenchPos, 'the place of the resistor');
      await app.undo();
      expectSame(await app.design(), before);
    });

    await step('Fit shows a part again that was dragged far out of the picture', async () => {
      const inView = () => app.part().then(() => true, () => false);
      for (let i = 0; i < 4; i++) await user.click('#btnZoomOut');
      const at = await app.part();
      await user.drag(at, moved(at, 0, 250));
      await user.click('#btnZoomBoard');
      assert.equal(await inView(), false, 'the part is so close to the board that this shows nothing');
      await app.fit();
      assert.equal(await inView(), true, 'the part is out of view');
    });
  }
};
