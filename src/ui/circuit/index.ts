// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lazy-Loaded Hardware Discrete Circuit Controller (Frameless Rotatable Parts, Manhattan Wires, Value/Net Editor & Schematic)
import {
  assignPartPinNet,
  connectPartPins,
  createEmptyCircuit,
  disconnectCircuitInternalEdge,
  disconnectCircuitPin,
  getDiscretePartDef,
  removeCircuitPart,
  rotateCircuitPart,
  setCircuitWireWaypoints,
  updateDiscretePartParams
} from '../../core/circuit';
import { escapeHtml, isLightTheme, state } from '../../core/state';
import { t } from '../../i18n/index';
import { appBus, type DerivedWorkspace } from '../../store/bus';
import type { BoardProfile, CircuitDocument, DiscretePartCategory } from '../../types';
import { $ } from '../dom-utils';
import { isCompactViewport } from '../layout/viewport';
import { placementInputFor } from '../workbench/placement/input';
import { cancelPlacement, getPlacementSnapshot, isPlacementActive, markPlacementSource } from '../workbench/placement/session';
import { registerDiscretePlacementHost } from '../workbench/placement/target-discrete';
import { clientToSvg } from '../workbench/shared';
import { getCircuitPartWorkbenchPos, renderCircuitWorkbenchLayer } from './canvas-layer';
import { bindCircuitInspectorEvents, renderCircuitInspectorHtml } from './inspector-panel';
import { bindCircuitPaletteEvents, renderCircuitPalettePanelHtml } from './palette-panel';
import { getWorldCircuitPartPins } from './part-svg';
import { createDiscretePlacementHost } from './placement-host';
import { renderHardwareSchematicOverlay, type SchematicMeterState } from './schematic-panel';
import {
  clearCircuitDragOverlay,
  collectCircuitWireDropTargets,
  findNearestCircuitDropTarget,
  renderCircuitDragOverlay
} from './wire-drag';
import type { SelectedCircuitWire } from './wire-renderer';

export interface HardwareCircuitController {
  sync(derived: DerivedWorkspace): void;
  setDisabled(): void;
  onLocaleChange(): void;
}

export function createHardwareCircuitController(): HardwareCircuitController {
  let catalogSource: 'modules' | 'circuit' = 'modules';
  let activeCategory: DiscretePartCategory | 'all' = 'all';
  let stageMode: 'workbench' | 'schematic' = 'workbench';
  let selectedPartId: string | null = null;
  let selectedWire: SelectedCircuitWire | null = null;
  let pendingWire: { readonly partId: string; readonly pinId: string } | null = null;
  let lastDerived: DerivedWorkspace | null = null;
  let globalEventsBound = false;

  const meterState: SchematicMeterState = {
    pinOutputs: {},
    externalVoltages: {},
    pressedSwitches: new Set()
  };

  function ensureCircuit(board: BoardProfile): CircuitDocument {
    if (state.circuit && state.circuit.boardId === board.id) {
      return state.circuit;
    }
    const created = createEmptyCircuit(board.id);
    state.circuit = created;
    return created;
  }

  function commitCircuit(next: CircuitDocument): void {
    appBus.emit('history:push');
    state.circuit = next;
    appBus.emit('workspace:recompute');
  }

  // Click-to-place (#71): the placement session reaches the circuit document only through this host.
  const selectPart = (partId: string): void => { selectedPartId = partId; selectedWire = null; pendingWire = null; };
  registerDiscretePlacementHost(createDiscretePlacementHost({
    getDoc: () => (lastDerived && state.circuit?.boardId === lastDerived.board.id ? state.circuit : null),
    ensureDoc: () => (lastDerived ? ensureCircuit(lastDerived.board) : null),
    commit: (next, partId) => { selectPart(partId); commitCircuit(next); },
    select: (partId) => { selectPart(partId); if (lastDerived) renderAll(lastDerived); },
    isLightTheme
  }));

  function deleteWire(wire: SelectedCircuitWire): void {
    if (!lastDerived || !state.circuit) return;
    selectedWire = null;
    const next =
      wire.kind === 'board'
        ? disconnectCircuitPin(state.circuit, wire.partId, wire.pinId)
        : disconnectCircuitInternalEdge(
            state.circuit,
            wire.netId,
            wire.partAId,
            wire.pinAId,
            wire.partBId,
            wire.pinBId
          );
    appBus.emit('ui:toast', { msg: t('circuit.wireDeleted', { net: wire.netLabel }) });
    commitCircuit(next);
  }

  function connectPinToBoard(partId: string, pinId: string, bpId: string): void {
    if (!lastDerived) return;
    const doc = ensureCircuit(lastDerived.board);
    const next = assignPartPinNet(doc, lastDerived.board, partId, pinId, {
      kind: 'board-pin',
      boardPinId: bpId
    });
    const part = doc.parts.find((p) => p.id === partId);
    appBus.emit('ui:toast', {
      msg: t('circuit.pinConnected', { a: `${part?.refDes || ''}:${pinId}`, b: bpId, net: bpId })
    });
    pendingWire = null;
    clearCircuitDragOverlay();
    commitCircuit(next);
  }

  function connectTwoPartPins(partAId: string, pinAId: string, partBId: string, pinBId: string): void {
    if (!lastDerived) return;
    const doc = ensureCircuit(lastDerived.board);
    const res = connectPartPins(doc, partAId, pinAId, partBId, pinBId);
    const pA = doc.parts.find((p) => p.id === partAId);
    const pB = doc.parts.find((p) => p.id === partBId);
    const netLbl = res.doc.nets.find((n) => n.id === res.netId)?.label || res.netId;
    pendingWire = null;
    selectedPartId = partBId;
    clearCircuitDragOverlay();
    appBus.emit('ui:toast', {
      msg: t('circuit.pinConnected', {
        a: `${pA?.refDes || ''}:${pinAId}`,
        b: `${pB?.refDes || ''}:${pinBId}`,
        net: netLbl
      })
    });
    commitCircuit(res.doc);
  }

  function updateWireBanner(): void {
    const banner = $('#circuitWireBanner') as HTMLElement | null;
    if (!banner) return;
    if (!pendingWire || !state.circuit) {
      banner.classList.add('hidden');
      banner.innerHTML = '';
      clearCircuitDragOverlay();
      return;
    }
    const part = state.circuit.parts.find((p) => p.id === pendingWire?.partId);
    const fromLabel = `${part?.refDes || 'Part'}:${pendingWire.pinId}`;
    banner.classList.remove('hidden');
    banner.innerHTML = `<span>⚡ ${escapeHtml(t('circuit.wireFromPin', { from: fromLabel }))}</span>`;
  }

  function bindGlobalHooksOnce(): void {
    if (globalEventsBound) return;
    globalEventsBound = true;

    const srcSwitch = $('#catalogSourceSwitch') as HTMLElement | null;
    srcSwitch?.querySelectorAll<HTMLElement>('[data-cat-src]').forEach((btn) => {
      btn.addEventListener('click', () => {
        catalogSource = btn.dataset.catSrc === 'circuit' ? 'circuit' : 'modules';
        if (lastDerived) renderAll(lastDerived);
      });
    });

    const stageSwitch = $('#hwStageModeSwitch') as HTMLElement | null;
    stageSwitch?.querySelectorAll<HTMLElement>('[data-hw-stage]').forEach((btn) => {
      btn.addEventListener('click', () => {
        stageMode = btn.dataset.hwStage === 'schematic' ? 'schematic' : 'workbench';
        if (stageMode === 'schematic') {
          pendingWire = null;
          selectedWire = null;
        }
        if (lastDerived) renderAll(lastDerived);
      });
    });

    const masterSvg = $('#masterSvg') as SVGSVGElement | null;
    masterSvg?.addEventListener('pointermove', (ev) => {
      if (!pendingWire || !state.circuit || stageMode !== 'workbench') return;
      const doc = state.circuit;
      const pIdx = doc.parts.findIndex((p) => p.id === pendingWire?.partId);
      const part = pIdx >= 0 ? doc.parts[pIdx] : null;
      const def = part ? getDiscretePartDef(part.partDefId, doc.customParts) : null;
      if (!part || !def) return;
      const pos = getCircuitPartWorkbenchPos(part, pIdx);
      const wp = getWorldCircuitPartPins(def, pos, part.rotation || 0, part.params).find((x) => x.pinId === pendingWire?.pinId);
      if (!wp) return;
      const getPos = (id: string, idx: number) => getCircuitPartWorkbenchPos(doc.parts.find((x) => x.id === id) || doc.parts[idx], idx);
      const targets = collectCircuitWireDropTargets(doc, part.id, wp.pinId, getPos);
      const cursorPt = clientToSvg(ev.clientX, ev.clientY);
      const snapped = findNearestCircuitDropTarget(targets, cursorPt);
      masterSvg.classList.add('wiring-drag');
      renderCircuitDragOverlay(
        { partId: part.id, pinId: wp.pinId, startPt: { x: wp.x, y: wp.y }, exitDir: wp.exitDir, color: '#38bdf8' },
        targets,
        cursorPt,
        snapped
      );
    });

    masterSvg?.addEventListener('click', (ev) => {
      if (!lastDerived) return;
      const target = ev.target as Element | null;
      const pinHit = target?.closest('.kcomp-pin-hit');
      if (pendingWire && pinHit) {
        const bpId = pinHit.getAttribute('data-pin');
        if (bpId) {
          ev.stopPropagation();
          connectPinToBoard(pendingWire.partId, pendingWire.pinId, bpId);
          return;
        }
      }
      if (pendingWire && !target?.closest('[data-circuit-pin]')) {
        pendingWire = null;
        clearCircuitDragOverlay();
        renderAll(lastDerived);
        return;
      }
      if (selectedWire && !target?.closest('[data-circuit-wire]') && !target?.closest('[data-circuit-card]')) {
        selectedWire = null;
        renderAll(lastDerived);
      }
    });

    window.addEventListener('keydown', (ev) => {
      const tag = (ev.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!lastDerived || !state.circuit || stageMode !== 'workbench') return;
      if (isPlacementActive()) return; // Esc / R / Enter belong to the placement session (#71)

      if (ev.key === 'Escape') {
        if (pendingWire || selectedWire) {
          pendingWire = null;
          selectedWire = null;
          renderAll(lastDerived);
        }
      } else if ((ev.key === 'Delete' || ev.key === 'Backspace') && selectedWire) {
        ev.preventDefault();
        deleteWire(selectedWire);
      } else if (ev.key.toLowerCase() === 'r' && !ev.ctrlKey && !ev.metaKey && selectedPartId && !state.focusedId) {
        ev.preventDefault();
        commitCircuit(rotateCircuitPart(state.circuit, selectedPartId, 90));
      }
    });
  }

  function handlePinClick(partId: string, pinId: string): void {
    if (!lastDerived) return;
    const doc = ensureCircuit(lastDerived.board);
    selectedWire = null;
    if (!pendingWire) {
      pendingWire = { partId, pinId };
      selectedPartId = partId;
      renderAll(lastDerived);
      return;
    }
    if (pendingWire.partId === partId && pendingWire.pinId === pinId) {
      pendingWire = null;
      renderAll(lastDerived);
      return;
    }
    const fromPinId = pendingWire.pinId;
    const fromPartId = pendingWire.partId;
    connectTwoPartPins(fromPartId, fromPinId, partId, pinId);
  }

  function renderAll(derived: DerivedWorkspace): void {
    lastDerived = derived;
    bindGlobalHooksOnce();

    const board = derived.board;
    const doc = state.circuit && state.circuit.boardId === board.id ? state.circuit : null;
    if (selectedPartId && !doc?.parts.some((p) => p.id === selectedPartId)) {
      selectedPartId = doc?.parts[0]?.id || null;
    }

    const srcSwitch = $('#catalogSourceSwitch') as HTMLElement | null;
    const modBody = $('#modulesCatalogBody') as HTMLElement | null;
    const circuitPanel = $('#circuitCatalogPanel') as HTMLElement | null;
    if (srcSwitch) {
      srcSwitch.classList.remove('hidden');
      srcSwitch.querySelectorAll<HTMLElement>('[data-cat-src]').forEach((b) => {
        const active = b.dataset.catSrc === catalogSource;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
    }
    if (modBody) modBody.classList.toggle('hidden', catalogSource === 'circuit');
    if (circuitPanel) {
      circuitPanel.classList.toggle('hidden', catalogSource !== 'circuit');
      if (catalogSource === 'circuit') {
        circuitPanel.innerHTML = renderCircuitPalettePanelHtml(doc, activeCategory);
        bindCircuitPaletteEvents(circuitPanel, {
          onSelectCategory: (cat) => {
            activeCategory = cat;
            if (lastDerived) renderAll(lastDerived);
          },
          onAddPart: (partDefId: string, ev: MouseEvent) => {
            appBus.emit('placement:request', {
              kind: 'discrete', id: partDefId, quick: ev.shiftKey, input: placementInputFor(ev), mobile: isCompactViewport()
            });
          }
        });
        markPlacementSource();
      }
    }

    const stageSwitch = $('#hwStageModeSwitch') as HTMLElement | null;
    const schemOverlay = $('#hwSchematicOverlay') as HTMLElement | null;
    if (stageSwitch) {
      stageSwitch.classList.remove('hidden');
      stageSwitch.querySelectorAll<HTMLElement>('[data-hw-stage]').forEach((b) => {
        const active = b.dataset.hwStage === stageMode;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
    }
    if (schemOverlay) {
      schemOverlay.classList.toggle('hidden', stageMode !== 'schematic');
      if (stageMode === 'schematic') {
        renderHardwareSchematicOverlay(schemOverlay, board, doc, selectedPartId, meterState, () => {
          if (lastDerived) renderAll(lastDerived);
        });
      }
    }

    const pendingKey = pendingWire ? `${pendingWire.partId}::${pendingWire.pinId}` : null;
    renderCircuitWorkbenchLayer(doc, {
      getSelectedPartId: () => selectedPartId,
      getSelectedWire: () => selectedWire,
      getPendingPinKey: () => pendingKey,
      onSelectPart: (partId) => {
        selectedPartId = partId;
        selectedWire = null;
        if (lastDerived) renderAll(lastDerived);
      },
      onRotatePart: (partId) => {
        if (!doc) return;
        selectedPartId = partId;
        selectedWire = null;
        commitCircuit(rotateCircuitPart(doc, partId, 90));
      },
      onClickPartPin: handlePinClick,
      onConnectBoardPin: connectPinToBoard,
      onConnectPartPin: connectTwoPartPins,
      onMovePart: (partId, x, y) => {
        if (!doc) return;
        const next: CircuitDocument = {
          ...doc,
          parts: doc.parts.map((p) => {
            if (p.id !== partId) return p;
            const { wireWaypoints: _resetWires, ...rest } = p;
            return { ...rest, workbenchPos: { x, y } };
          })
        };
        selectedPartId = partId;
        commitCircuit(next);
      },
      onSelectWire: (wire) => {
        selectedWire = wire;
        if (lastDerived) renderAll(lastDerived);
      },
      onDeleteWire: deleteWire,
      onCommitWaypoints: (partId, wireKey, waypoints) => {
        if (!doc) return;
        if (waypoints === null) {
          appBus.emit('ui:toast', { msg: t('circuit.wireReset') });
        }
        commitCircuit(setCircuitWireWaypoints(doc, partId, wireKey, waypoints));
      }
    });
    updateWireBanner();

    const inspSlot = $('#circuitInspectorSlot') as HTMLElement | null;
    if (inspSlot) {
      const html = renderCircuitInspectorHtml(board, doc, selectedPartId, pendingKey);
      inspSlot.classList.toggle('hidden', !html);
      inspSlot.innerHTML = html;
      if (html) {
        bindCircuitInspectorEvents(inspSlot, {
          onSelectPart: (partId) => {
            selectedPartId = partId;
            selectedWire = null;
            if (lastDerived) renderAll(lastDerived);
          },
          onUpdatePartParams: (partId, patch) => {
            if (!doc) return;
            commitCircuit(updateDiscretePartParams(doc, partId, patch));
          },
          onAssignPinNet: (partId, pinId, target) => {
            if (!doc) return;
            selectedWire = null;
            commitCircuit(assignPartPinNet(doc, board, partId, pinId, target));
          },
          onStartWireFromPin: (partId, pinId) => handlePinClick(partId, pinId),
          onRemovePart: (partId) => {
            if (!doc) return;
            pendingWire = null;
            selectedWire = null;
            const next = removeCircuitPart(doc, partId, false);
            selectedPartId = next.parts[0]?.id || null;
            commitCircuit(next);
          },
          onOpenShield: () => {
            const shieldBtn = document.querySelector<HTMLElement>('[data-workspace-tab="shield"]');
            shieldBtn?.click();
          }
        });
      }
    }
  }

  return {
    sync(derived: DerivedWorkspace): void {
      renderAll(derived);
    },
    setDisabled(): void {
      if (getPlacementSnapshot()?.kind === 'discrete') cancelPlacement();
      catalogSource = 'modules';
      stageMode = 'workbench';
      pendingWire = null;
      selectedWire = null;
      const hideIds = [
        '#catalogSourceSwitch',
        '#circuitCatalogPanel',
        '#hwStageModeSwitch',
        '#hwSchematicOverlay',
        '#circuitWireBanner',
        '#circuitInspectorSlot'
      ];
      for (const id of hideIds) {
        const el = $(id) as HTMLElement | null;
        if (el) el.classList.add('hidden');
      }
      const modBody = $('#modulesCatalogBody') as HTMLElement | null;
      if (modBody) modBody.classList.remove('hidden');
      const cw = $('#circuitWiresLayer') as SVGElement | null;
      if (cw) cw.innerHTML = '';
      const cl = $('#circuitLayer') as SVGElement | null;
      if (cl) cl.innerHTML = '';
    },
    onLocaleChange(): void {
      if (lastDerived) renderAll(lastDerived);
    }
  };
}
