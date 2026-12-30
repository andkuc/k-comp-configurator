// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Phase v0.5.0-b Verification: modules and circuit parts of the Hardware view on the Shield
import { describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog';
import { syncHardwareAndCircuitToShield } from '../core/circuit';
import { buildMechanicalAssemblyIR, getFootprintDef } from '../core/shield';
import { initI18n } from '../i18n';
import { projectStore, settingsStore } from '../store';
import { addComponent } from '../store/project';
import { activateWorkspace, initWorkspaceShell, resetWorkspaceShell } from '../workspaces';
import { giveEveryModuleArt } from './helpers/component-art';
import { state, useBoard } from './helpers/project-state';

function resetBoard(boardId: string) {
  initI18n();
  projectStore.reset();
  const board = useBoard(boardId);
  state.codeProfile = board.defaultCodeProfile;
  state.active = [];
  state.codeBlocks = [];
  state.onboard = {};
  for (const ob of board.onboardPeripherals) {
    state.onboard[ob.id] = Boolean(ob.defaultEnabled);
  }
  state.circuit = null;
  state.shield = null;
  giveEveryModuleArt();
  return board;
}

describe('From the breadboard to the Shield (v0.5.0-b)', () => {
  it('a module comes with its size, its I2C nets and the vent for the enclosure', async () => {
    const board = resetBoard('kcomp-v2');
    await addComponent('bmp280');
    const { doc } = syncHardwareAndCircuitToShield({ board, catalog: CATALOG, activeModules: state.active, circuit: null });
    const bmp = doc.parts.find((p) => p.sourceModuleCompId === 'bmp280')!;
    expect(bmp.moduleBridgeMode).toBe('socket-on-shield');
    expect(getFootprintDef(bmp.footprintId)!.moduleGeometry?.widthMm).toBe(11.5);
    expect(Object.values(bmp.padNets)).toEqual(expect.arrayContaining(['NET_I2C_SDA', 'NET_I2C_SCL']));
    expect(buildMechanicalAssemblyIR(board, doc).enclosureFeatures.some((f) => f.id.includes('env_vent'))).toBe(true);
  });

  it('auto-syncs Hardware modules & discrete CircuitDocument parts into the 4-phase Shield Layout UI', async () => {
    const board = resetBoard('kcomp-v2');
    resetWorkspaceShell();
    settingsStore.applyPreset('professional', false);
    document.body.innerHTML = `
      <div id="workspaceSwitchSlot"></div>
      <main id="workspace"></main>
      <section id="workspaceStage" class="hidden"></section>
    `;
    const { addDiscretePart, assignPartPinNet, connectPartPins, createEmptyCircuit } = await import('../core/circuit');
    await addComponent('bmp280');
    let cDoc = createEmptyCircuit('kcomp-v2');
    const r = addDiscretePart(cDoc, 'resistor', { params: { resistanceOhm: 330 } });
    const led = addDiscretePart(r.doc, 'led', { params: { color: 'green' } });
    cDoc = assignPartPinNet(led.doc, board, r.part.id, '1', { kind: 'board-pin', boardPinId: 'D8' });
    cDoc = assignPartPinNet(cDoc, board, led.part.id, 'K', { kind: 'board-pin', boardPinId: 'GND' });
    state.circuit = connectPartPins(cDoc, r.part.id, '2', led.part.id, 'A').doc;
    projectStore.recompute();
    initWorkspaceShell();

    await activateWorkspace('shield');
    const stage = document.getElementById('workspaceStage')!;
    expect(stage.innerHTML).toContain('BMP280');
    expect(stage.innerHTML).toContain('1. Place');
    expect(stage.innerHTML).toContain('2. Route');
    expect(state.shield?.parts.some((p) => p.partDefId === 'resistor')).toBe(true);
    expect(state.shield?.parts.some((p) => p.sourceModuleCompId === 'bmp280')).toBe(true);
  });
});
