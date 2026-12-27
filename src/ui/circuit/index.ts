// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lazy-Loaded Hardware Discrete Circuit Controller (Frameless Rotatable Parts, Manhattan Wires, Value/Net Editor & Schematic)
import {
  assignPartPinNet,
  connectPartPins,
  createEmptyCircuit,
  disconnectCircuitInternalEdge,
  disconnectCircuitPin,
  removeCircuitPart,
  rotateCircuitPart,
  setCircuitWireWaypoints,
  updateDiscretePartParams
} from '../../core/circuit';
import { isLightTheme, state } from '../../core/state';
import { t } from '../../i18n/index';
import { appBus, type DerivedWorkspace } from '../../store/bus';
import { uiSessionStore } from '../../store/ui-session';
import type { BoardProfile, CircuitDocument, DiscretePartCategory } from '../../types';
import { hideCircuitSlots, showCatalogSwitch, type CatalogSource, type CircuitUiScope } from '../circuit-slots';
import { $ } from '../dom-utils';
import { isLayerOpen } from '../layout/dialog';
import { isMobileShell } from '../layout/viewport';
import { registerSelectionOwner, setPendingLink } from '../workbench/canvas-selection';
import { placementInputFor } from '../workbench/placement/input';
import { cancelPlacement, getPlacementSnapshot, isPlacementActive, markPlacementSource } from '../workbench/placement/session';
import { registerDiscretePlacementHost } from '../workbench/placement/target-discrete';
import { clientToSvg } from '../workbench/shared';
import { renderCircuitWorkbenchLayer } from './canvas-layer';
import { openHolderCard } from './holder-editor';
import { bindCircuitInspectorEvents, renderCircuitInspectorHtml, revealCircuitInspector } from './inspector-panel';
import { createModuleWires, followCircuit } from './module-wires';
import { bindCircuitPaletteEvents, renderCircuitPalettePanelHtml } from './palette-panel';
import { renderPendingWire, renderPendingWireBanner, type PendingWire } from './pending-wire';
import { createDiscretePlacementHost } from './placement-host';
import { renderHardwareSchematicOverlay, type SchematicMeterState } from './schematic-panel';
import { createSupplyActions } from './supply-actions';
import { clearCircuitDragOverlay } from './wire-drag';
import type { SelectedCircuitWire } from './wire-renderer';

export interface HardwareCircuitController {
  sync(derived: DerivedWorkspace, scope: CircuitUiScope): void;
  setDisabled(): void;
  onLocaleChange(): void;
}

/** `catalogSource`: the half of the parts list that is open at first; a click on "Power" is what loads this code. */
export function createHardwareCircuitController(catalogSource: CatalogSource = 'modules'): HardwareCircuitController {
  let scope: CircuitUiScope = 'full';
  let activeCategory: DiscretePartCategory | 'all' = 'all';
  let stageMode: 'workbench' | 'schematic' = 'workbench';
  let selectedPartId: string | null = null;
  let selectedWire: SelectedCircuitWire | null = null;
  let pendingWire: PendingWire | null = null;
  let lastDerived: DerivedWorkspace | null = null;
  let globalEventsBound = false;
  let drawWires: () => void = () => {};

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

  function commitCircuit(next: CircuitDocument, alsoInStep?: () => void): void {
    appBus.emit('history:push');
    const prev = state.circuit;
    state.circuit = next;
    alsoInStep?.();
    followCircuit(state.active, prev, next);
    appBus.emit('workspace:recompute');
  }

  // Click-to-place (#71): the placement session reaches the circuit document only through this host.
  const selectPart = (partId: string): void => { selectedPartId = partId; selectedWire = null; pendingWire = null; };
  registerSelectionOwner('circuit', {
    clear() {
      const had = Boolean(selectedPartId || selectedWire);
      selectedPartId = null;
      selectedWire = null;
      return had;
    }
  });
  registerDiscretePlacementHost(createDiscretePlacementHost({
    getDoc: () => (lastDerived && state.circuit?.boardId === lastDerived.board.id ? state.circuit : null),
    getBoard: () => lastDerived?.board ?? null,
    ensureDoc: () => (lastDerived ? ensureCircuit(lastDerived.board) : null),
    commit: (next, partId) => { selectPart(partId); commitCircuit(next); },
    select: (partId) => { selectPart(partId); if (lastDerived) renderAll(lastDerived); },
    isLightTheme
  }));

  function deleteWire(wire: SelectedCircuitWire): void {
    if (!lastDerived || !state.circuit) return;
    selectedWire = null;
    if (wire.kind === 'module') {
      appBus.emit('ui:toast', { msg: t('circuit.wireDeleted', { net: wire.netLabel }) });
      moduleWires.release(wire.instanceId, wire.modulePinId);
      return;
    }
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

  const moduleWires = createModuleWires({
    getActive: () => state.active,
    getCircuit: () => (scope !== 'off' && state.circuit?.boardId === lastDerived?.board.id ? state.circuit : null),
    getBoard: () => lastDerived?.board ?? null,
    commit: commitCircuit,
    redraw: () => drawWires()
  });

  function connectModulePin(partId: string, pinId: string, instanceId: string, modulePinId: string): void {
    pendingWire = null;
    selectedPartId = partId;
    clearCircuitDragOverlay();
    moduleWires.connect(partId, pinId, instanceId, modulePinId);
  }

  function measureHolder(partId: string): void {
    const part = state.circuit?.parts.find((p) => p.id === partId);
    if (part) openHolderCard(part, (patch) => { if (state.circuit) commitCircuit(updateDiscretePartParams(state.circuit, partId, patch)); });
  }

  /** Banner, drop rings, and the tap on a board pin that ends the wire (#95). */
  function syncPendingWire(): void {
    const from = pendingWire;
    renderPendingWireBanner(state.circuit, from);
    setPendingLink(from && {
      toBoardPin: (boardPinId) => connectPinToBoard(from.partId, from.pinId, boardPinId),
      cancel() {
        pendingWire = null;
        if (lastDerived) renderAll(lastDerived);
      }
    });
  }

  function bindGlobalHooksOnce(): void {
    if (globalEventsBound) return;
    globalEventsBound = true;

    // A click on a supply warning opens the card of the source it is about.
    appBus.on('target:flash', ({ circuitPartId }) => {
      if (!circuitPartId || !lastDerived || !state.circuit?.parts.some((p) => p.id === circuitPartId)) return;
      selectPart(circuitPartId);
      renderAll(lastDerived);
      if (!isMobileShell()) revealCircuitInspector();
    });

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
      if (!pendingWire || !state.circuit || stageMode !== 'workbench' || ev.pointerType === 'touch') return;
      renderPendingWire(state.circuit, pendingWire, clientToSvg(ev.clientX, ev.clientY));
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
      if (uiSessionStore.get().activeWorkspace !== 'hardware') return; // the selection is out of sight there (#130)
      if (isPlacementActive()) return; // Esc / R / Enter belong to the placement session (#71)
      if (ev.key !== 'Escape' && isLayerOpen()) return; // the circuit lies behind a dialog (#133)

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

  function handlePinClick(partId: string, pinId: string, touch = false): void {
    if (!lastDerived) return;
    ensureCircuit(lastDerived.board);
    selectedWire = null;
    if (!pendingWire) {
      pendingWire = { partId, pinId, touch };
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

    const modBody = $('#modulesCatalogBody') as HTMLElement | null;
    const circuitPanel = $('#circuitCatalogPanel') as HTMLElement | null;
    showCatalogSwitch(catalogSource, scope);
    if (modBody) modBody.classList.toggle('hidden', catalogSource === 'circuit');
    if (circuitPanel) {
      circuitPanel.classList.toggle('hidden', catalogSource !== 'circuit');
      if (catalogSource === 'circuit') {
        circuitPanel.innerHTML = renderCircuitPalettePanelHtml(doc, activeCategory, scope);
        bindCircuitPaletteEvents(circuitPanel, {
          onSelectCategory: (cat) => {
            activeCategory = cat;
            if (lastDerived) renderAll(lastDerived);
          },
          onAddPart: (partDefId: string, ev: MouseEvent) => {
            appBus.emit('placement:request', {
              kind: 'discrete', id: partDefId, quick: ev.shiftKey, input: placementInputFor(ev), mobile: isMobileShell()
            });
          }
        });
        markPlacementSource();
      }
    }

    const stageSwitch = $('#hwStageModeSwitch') as HTMLElement | null;
    const schemOverlay = $('#hwSchematicOverlay') as HTMLElement | null;
    // The short power list starts without a schematic; it comes with the first part.
    const hasStageSwitch = scope === 'full' || Boolean(doc?.parts.length);
    if (!hasStageSwitch) stageMode = 'workbench';
    if (stageSwitch) {
      stageSwitch.classList.toggle('hidden', !hasStageSwitch);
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

    const removePart = (partId: string): void => {
      if (!doc) return;
      pendingWire = null;
      selectedWire = null;
      const next = removeCircuitPart(doc, partId, false);
      selectedPartId = next.parts[0]?.id || null;
      commitCircuit(next);
    };
    const pendingKey = pendingWire ? `${pendingWire.partId}::${pendingWire.pinId}` : null;
    drawWires = renderCircuitWorkbenchLayer(doc, {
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
      onConnectModulePin: connectModulePin,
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
      setSelection: (partId, wire) => {
        selectedPartId = partId;
        selectedWire = wire;
      },
      onRemovePart: removePart,
      onShowProperties: revealCircuitInspector,
      onDeleteWire: deleteWire,
      onCommitWaypoints: (partId, wireKey, waypoints) => {
        if (!doc) return;
        if (waypoints === null) {
          appBus.emit('ui:toast', { msg: t('circuit.wireReset') });
        }
        commitCircuit(setCircuitWireWaypoints(doc, partId, wireKey, waypoints));
      },
      onCommitModuleWaypoints: moduleWires.setWaypoints
    });
    syncPendingWire();

    const inspSlot = $('#circuitInspectorSlot') as HTMLElement | null;
    if (inspSlot) {
      const html = renderCircuitInspectorHtml(board, doc, selectedPartId, pendingKey, derived.supplies, state.codeBlocks);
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
          onStartWireFromPin: (partId, pinId, ev) => {
            handlePinClick(partId, pinId, placementInputFor(ev) === 'touch');
            appBus.emit('ui:showBoard'); // the second pin is on the canvas; phones show one panel at a time
          },
          onRemovePart: removePart,
          ...createSupplyActions(doc, board, derived.usbCurrent.total, commitCircuit),
          onOpenHolderCard: measureHolder,
          onOpenShield: () => appBus.emit('workspace:open', { workspaceId: 'shield' })
        });
      }
    }
  }

  return {
    sync(derived: DerivedWorkspace, nextScope: CircuitUiScope): void {
      scope = nextScope;
      renderAll(derived);
    },
    setDisabled(): void {
      if (getPlacementSnapshot()?.kind === 'discrete') cancelPlacement();
      catalogSource = 'modules';
      stageMode = 'workbench';
      pendingWire = null;
      selectedWire = null;
      setPendingLink(null);
      drawWires = () => {};
      hideCircuitSlots();
    },
    onLocaleChange(): void {
      if (lastDerived) renderAll(lastDerived);
    }
  };
}
