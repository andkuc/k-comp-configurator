// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Wires between modules and circuit parts: connect, release and lay them, each in one undo step (second supply, #194)
import { netForModulePin } from '../../core/circuit';
import {
  autoConnectPendingPins, clearSupplyNet, disconnectModuleFromSource, getCompDef, getDisplayLabel, getSupplyPin, setSupplyNet, syncModulesWithCircuit
} from '../../core/hardware';
import type { Point2D } from '../../core/routing';
import { t } from '../../i18n/index';
import { appBus } from '../../store/bus';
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
  connect(partId: string, pinId: string, instanceId: string, modulePinId: string): void;
  release(instanceId: string, modulePinId: string): void;
  setWaypoints(instanceId: string, modulePinId: string, waypoints: Point2D[] | null): void;
}

/** After a change of the circuit: the module pins follow, and a module that lost its battery is named. */
export function followCircuit(active: ReadonlyArray<ActiveComponentInstance>, prev: CircuitDocument | null, next: CircuitDocument): void {
  const lost = syncModulesWithCircuit(active, prev, next);
  if (lost.length > 0) appBus.emit('ui:toast', { msg: t('supply.sourceGone', { name: lost.map((def) => getDisplayLabel(def)).join(', ') }) });
}

export function createModuleWires(deps: ModuleWireDeps): ModuleWires {
  const find = (instanceId: string): ActiveComponentInstance | undefined => deps.getActive().find((i) => i.instanceId === instanceId);

  /** One undo step for a change of the modules alone. */
  const change = (edit: () => void): void => {
    appBus.emit('history:push');
    edit();
    appBus.emit('workspace:recompute');
  };

  const wires: ModuleWires = {
    connect(partId, pinId, instanceId, modulePinId) {
      const inst = find(instanceId);
      const doc = deps.getCircuit();
      const board = deps.getBoard();
      const joined = inst && doc && board ? netForModulePin(doc, board, partId, pinId, getSupplyPin(inst)?.id === modulePinId) : null;
      if (!inst || !joined) return;
      appBus.emit('ui:toast', {
        msg: t('circuit.pinConnected', {
          a: `${joined.doc.parts.find((p) => p.id === partId)?.refDes ?? ''}:${pinId}`,
          b: `${getDisplayLabel(getCompDef(inst.compId))} ${modulePinId}`,
          net: joined.doc.nets.find((n) => n.id === joined.netId)?.label ?? joined.netId
        })
      });
      deps.commit(joined.doc, () => { setSupplyNet(inst, modulePinId, joined.netId); });
    },

    /** Without its plus wire a module goes back to the board; without the ground wire only that one is gone. */
    release(instanceId, modulePinId) {
      const inst = find(instanceId);
      if (!inst) return;
      change(() => {
        if (getSupplyPin(inst)?.id === modulePinId) disconnectModuleFromSource(inst);
        else {
          clearSupplyNet(inst, modulePinId);
          autoConnectPendingPins();
        }
      });
    },

    setWaypoints(instanceId, modulePinId, waypoints) {
      const inst = find(instanceId);
      if (!inst) return;
      if (waypoints === null) appBus.emit('ui:toast', { msg: t('circuit.wireReset') });
      change(() => {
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
    connect: (instanceId, modulePinId, target) => wires.connect(target.partId, target.pinId, instanceId, modulePinId),
    redraw: deps.redraw
  });
  return wires;
}
