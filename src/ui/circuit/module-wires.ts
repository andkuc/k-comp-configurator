// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Wires between modules and circuit parts: connect, release and lay them, each in one undo step (second supply, #194)
import { netForModulePin } from '../../core/circuit';
import {
  autoConnectPendingPins, clearSupplyNet, disconnectModuleFromSource, getCompDef, getDisplayLabel, getSupplyPin, setSupplyNet
} from '../../core/hardware';
import type { Point2D } from '../../core/routing';
import { t } from '../../i18n/index';
import { appBus } from '../../store/bus';
import { editModule } from '../../store/project';
import type { ActiveComponentInstance, BoardProfile, CircuitDocument } from '../../types';
import { setModuleLinkHost } from '../workbench/wires/module-links';
import { getCircuitPartWorkbenchPos } from './canvas-layer';
import type { CommitCircuit } from './supply-actions';
import { listModuleLinkTargets } from './wire-drag';

export interface ModuleWireDeps {
  getActive(): ReadonlyArray<ActiveComponentInstance>;
  /** The circuit of the active board, `null` while the circuit is out of sight. */
  getCircuit(): CircuitDocument | null;
  getBoard(): BoardProfile | null;
  commit: CommitCircuit;
  redraw(): void;
}

export interface ModuleWires {
  /** Returns whether these two can be connected. */
  connect(partId: string, pinId: string, instanceId: string, modulePinId: string): boolean;
  release(instanceId: string, modulePinId: string): void;
  setWaypoints(instanceId: string, modulePinId: string, waypoints: Point2D[] | null): void;
}

export function createModuleWires(deps: ModuleWireDeps): ModuleWires {
  const find = (instanceId: string): ActiveComponentInstance | undefined => deps.getActive().find((i) => i.instanceId === instanceId);

  const wires: ModuleWires = {
    connect(partId, pinId, instanceId, modulePinId) {
      const inst = find(instanceId);
      const doc = deps.getCircuit();
      const board = deps.getBoard();
      const joined = inst && doc && board ? netForModulePin(doc, board, partId, pinId, getSupplyPin(inst)?.id === modulePinId) : null;
      if (!inst || !joined) return false;
      appBus.emit('ui:toast', {
        msg: t('circuit.pinConnected', {
          a: `${joined.doc.parts.find((p) => p.id === partId)?.refDes ?? ''}:${pinId}`,
          b: `${getDisplayLabel(getCompDef(inst.compId))} ${modulePinId}`,
          net: joined.doc.nets.find((n) => n.id === joined.netId)?.label ?? joined.netId
        })
      });
      deps.commit(joined.doc, (p) => {
        const live = p.active.find((i) => i.instanceId === instanceId);
        if (live) setSupplyNet(live, modulePinId, joined.netId);
      });
      return true;
    },

    /** Without its plus wire a module goes back to the board; without the ground wire only that one is gone. */
    release(instanceId, modulePinId) {
      editModule(instanceId, (inst, p) => {
        if (getSupplyPin(inst)?.id === modulePinId) disconnectModuleFromSource(p, inst);
        else {
          clearSupplyNet(inst, modulePinId);
          autoConnectPendingPins(p);
        }
      });
    },

    setWaypoints(instanceId, modulePinId, waypoints) {
      if (waypoints === null) appBus.emit('ui:toast', { msg: t('circuit.wireReset') });
      editModule(instanceId, (inst) => {
        const { [modulePinId]: _old, ...others } = inst.wireWaypoints ?? {};
        inst.wireWaypoints = { ...others, ...(waypoints?.length ? { [modulePinId]: waypoints } : {}) };
      });
    }
  };

  setModuleLinkHost({
    listTargets() {
      const doc = deps.getCircuit();
      return doc ? listModuleLinkTargets(doc, (id, idx) => getCircuitPartWorkbenchPos(doc.parts.find((p) => p.id === id) ?? doc.parts[idx], idx)) : [];
    },
    connect: (instanceId, modulePinId, target) => { wires.connect(target.partId, target.pinId, instanceId, modulePinId); },
    redraw: deps.redraw
  });
  return wires;
}
