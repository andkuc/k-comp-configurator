// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lazy-Loaded Hardware Discrete Circuit Controller (Frameless Rotatable Parts, Manhattan Wires, Value/Net Editor & Schematic)
import {
  assignPartPinNet,
  connectPartPins,
  disconnectCircuitInternalEdge,
  disconnectCircuitPin,
  removeCircuitPart,
  rotateCircuitPart,
  setCircuitWireWaypoints,
  updateDiscretePartParams
} from '../../core/circuit';
import type { Point2D } from '../../core/routing';
import { state } from '../../store/state';
import { t } from '../../i18n/index';
import { appBus } from '../../store/bus';
import { canvasSelection } from '../../store/canvas-selection';
import { setCircuit } from '../../store/project';
import { isLightTheme } from '../../store/ui-session';
import type { BoardProfile, CircuitDocument, CircuitWireRef, DerivedWorkspace, DiscretePartCategory } from '../../types';
import { hideCircuitSlots, showCatalogSwitch, type CatalogSource, type CircuitUiScope } from '../circuit-slots';
import { $ } from '../dom-utils';
import { isMobileShell } from '../layout/viewport';
import { setHtml } from '../markup';
import { clearCanvasSelection, registerSelectionKeys, selectOnCanvas, setPendingLink } from '../workbench/canvas-selection';
import { placementInputFor } from '../workbench/placement/input';
import { cancelPlacement, getPlacementSnapshot, markPlacementSource } from '../workbench/placement/session';
import { registerDiscretePlacementHost } from '../workbench/placement/target-discrete';
import { clientToSvg } from '../workbench/shared';
import { renderCircuitWorkbenchLayer, type CircuitCanvasCallbacks } from './canvas-layer';
import { openHolderCard } from './holder-editor';
import { bindCircuitInspectorEvents, renderCircuitInspectorHtml, revealCircuitInspector } from './inspector-panel';
import { createModuleWires } from './module-wires';
import { bindCircuitPaletteEvents, renderCircuitPalettePanelHtml } from './palette-panel';
import { renderPendingWire, renderPendingWireBanner, type PendingWire } from './pending-wire';
import { createDiscretePlacementHost } from './placement-host';
import { createMeterState, renderHardwareSchematicOverlay } from './schematic-panel';
import { createSupplyActions, type CommitCircuit } from './supply-actions';

export interface HardwareCircuitController {
  sync(derived: DerivedWorkspace, scope: CircuitUiScope): void;
  /** Draws only what is on the canvas. */
  drawCanvas(): void;
  setDisabled(): void;
  onLocaleChange(): void;
}

/** `catalogSource`: the half of the parts list that is open at first; a click on "Power" is what loads this code. */
export function createHardwareCircuitController(catalogSource: CatalogSource = 'modules'): HardwareCircuitController {
  let scope: CircuitUiScope = 'full';
  let activeCategory: DiscretePartCategory | 'all' = 'all';
  let stageMode: 'workbench' | 'schematic' = 'workbench';
  /** The part in the inspector: the one that was selected last, it stays there when something else is selected. */
  let shownPartId: string | null = null;
  let pendingWire: PendingWire | null = null;
  /** `null` while the circuit is out of sight. */
  let lastDerived: DerivedWorkspace | null = null;
  let drawWires: () => void = () => {};

  let meterState = createMeterState();

  const getBoard = (): BoardProfile | null => lastDerived?.board ?? null;
  /** The circuit on the canvas. The project gets one with the first part. */
  const getCircuit = (): CircuitDocument | null => (state.circuit && state.circuit.boardId === getBoard()?.id ? state.circuit : null);
  const findPart = (partId: string): CircuitDocument['parts'][number] | undefined => getCircuit()?.parts.find((p) => p.id === partId);

  /** One undo step. Draws in any case: the selection or the waiting wire may be another one now. */
  const commit: CommitCircuit = (next, alsoInStep) => { setCircuit(next, alsoInStep, { redraw: 'always' }); };
  const edit = (change: (doc: CircuitDocument) => CircuitDocument): void => {
    const doc = getCircuit();
    if (doc) commit(change(doc));
  };
  const redraw = (): void => { if (lastDerived) renderAll(lastDerived); };
  const selectPart = (partId: string): void => selectOnCanvas({ kind: 'part', partId });

  const moduleWires = createModuleWires({ getActive: () => state.active, getCircuit, getBoard, commit, redraw: () => drawWires() });

  function rotatePart(partId: string, deltaDeg = 90): void {
    canvasSelection.set({ kind: 'part', partId });
    edit((doc) => rotateCircuitPart(doc, partId, deltaDeg));
  }

  function movePart(partId: string, x: number, y: number): void {
    canvasSelection.set({ kind: 'part', partId });
    edit((doc) => ({
      ...doc,
      parts: doc.parts.map((p) => {
        if (p.id !== partId) return p;
        const { wireWaypoints: _resetWires, ...rest } = p;
        return { ...rest, workbenchPos: { x, y } };
      })
    }));
  }

  const removePart = (partId: string): void => edit((doc) => removeCircuitPart(doc, partId, false));

  function deleteWire(wire: CircuitWireRef): void {
    if (!getCircuit()) return;
    appBus.emit('ui:toast', { msg: t('circuit.wireDeleted', { net: wire.netLabel }) });
    if (wire.kind === 'module') moduleWires.release(wire.instanceId, wire.modulePinId);
    else if (wire.kind === 'board') edit((doc) => disconnectCircuitPin(doc, wire.partId, wire.pinId));
    else edit((doc) => disconnectCircuitInternalEdge(doc, wire.netId, wire.partAId, wire.pinAId, wire.partBId, wire.pinBId));
  }

  function setWireRoute(partId: string, wireKey: string, waypoints: Point2D[] | null): void {
    if (waypoints === null) appBus.emit('ui:toast', { msg: t('circuit.wireReset') });
    edit((doc) => setCircuitWireWaypoints(doc, partId, wireKey, waypoints));
  }

  function connectPinToBoard(partId: string, pinId: string, boardPinId: string): void {
    const doc = getCircuit();
    const board = getBoard();
    if (!doc || !board) return;
    pendingWire = null;
    appBus.emit('ui:toast', {
      msg: t('circuit.pinConnected', { a: `${findPart(partId)?.refDes || ''}:${pinId}`, b: boardPinId, net: boardPinId })
    });
    commit(assignPartPinNet(doc, board, partId, pinId, { kind: 'board-pin', boardPinId }));
  }

  function connectTwoPartPins(partAId: string, pinAId: string, partBId: string, pinBId: string): void {
    const doc = getCircuit();
    if (!doc) return;
    const res = connectPartPins(doc, partAId, pinAId, partBId, pinBId);
    pendingWire = null;
    canvasSelection.set({ kind: 'part', partId: partBId });
    appBus.emit('ui:toast', {
      msg: t('circuit.pinConnected', {
        a: `${findPart(partAId)?.refDes || ''}:${pinAId}`,
        b: `${findPart(partBId)?.refDes || ''}:${pinBId}`,
        net: res.doc.nets.find((n) => n.id === res.netId)?.label || res.netId
      })
    });
    commit(res.doc);
  }

  function connectModulePin(partId: string, pinId: string, instanceId: string, modulePinId: string): void {
    pendingWire = null;
    canvasSelection.set({ kind: 'part', partId });
    if (!moduleWires.connect(partId, pinId, instanceId, modulePinId)) redraw();
  }

  /** The first pin waits for the second one, or gives up when it is the same. */
  function handlePinClick(partId: string, pinId: string, touch = false): void {
    if (pendingWire && (pendingWire.partId !== partId || pendingWire.pinId !== pinId)) {
      connectTwoPartPins(pendingWire.partId, pendingWire.pinId, partId, pinId);
      return;
    }
    pendingWire = pendingWire ? null : { partId, pinId, touch };
    selectPart(partId);
  }

  function measureHolder(partId: string): void {
    const part = findPart(partId);
    if (part) openHolderCard(part, (patch) => edit((doc) => updateDiscretePartParams(doc, partId, patch)));
  }

  /** Banner, drop rings, and the click or tap on a board pin that ends the wire (#95). */
  function syncPendingWire(): void {
    const from = pendingWire;
    renderPendingWireBanner(getCircuit(), from);
    setPendingLink(from && {
      toBoardPin: (boardPinId) => connectPinToBoard(from.partId, from.pinId, boardPinId),
      cancel() {
        pendingWire = null;
        redraw();
      }
    });
  }

  function bindPage(): void {
    // Undo and redo keep what is set at the multimeter; another design starts with a fresh one.
    appBus.on('design:replaced', ({ reason }) => { if (reason !== 'history') meterState = createMeterState(); });
    // A click on a supply warning opens the card of the source it is about.
    appBus.on('target:flash', ({ circuitPartId }) => {
      if (!circuitPartId || !findPart(circuitPartId)) return;
      pendingWire = null;
      selectPart(circuitPartId);
      if (!isMobileShell()) revealCircuitInspector();
    });

    document.querySelectorAll<HTMLElement>('#catalogSourceSwitch [data-cat-src]').forEach((btn) => {
      btn.addEventListener('click', () => {
        catalogSource = btn.dataset.catSrc === 'circuit' ? 'circuit' : 'modules';
        redraw();
      });
    });

    document.querySelectorAll<HTMLElement>('#hwStageModeSwitch [data-hw-stage]').forEach((btn) => {
      btn.addEventListener('click', () => {
        stageMode = btn.dataset.hwStage === 'schematic' ? 'schematic' : 'workbench';
        if (stageMode === 'schematic') {
          pendingWire = null;
          // The schematic shows a selected part, too; modules and wires of the canvas are behind it
          if (!canvasSelection.partId()) clearCanvasSelection();
        }
        redraw();
      });
    });

    document.querySelector<SVGSVGElement>('#masterSvg')?.addEventListener('pointermove', (ev) => {
      const doc = getCircuit();
      if (!pendingWire || !doc || stageMode !== 'workbench' || ev.pointerType === 'touch') return;
      renderPendingWire(doc, pendingWire, clientToSvg(ev.clientX, ev.clientY));
    });
  }

  registerSelectionKeys('circuit', (selection) => {
    if (selection.kind === 'module' || stageMode !== 'workbench') return null;
    return selection.kind === 'wire'
      ? { remove: () => deleteWire(selection.wire) }
      : { remove: () => removePart(selection.partId), rotate: (deltaDeg) => rotatePart(selection.partId, deltaDeg) };
  });

  // Click-to-place (#71): the placement session reaches the circuit document only through this host.
  registerDiscretePlacementHost(createDiscretePlacementHost({
    getDoc: getCircuit,
    getBoardSetup: () => (lastDerived ? state : null),
    commit(next, partId) {
      pendingWire = null;
      canvasSelection.set({ kind: 'part', partId });
      commit(next);
    },
    select(partId) {
      pendingWire = null;
      selectPart(partId);
    },
    isLightTheme
  }));

  const canvasCallbacks: CircuitCanvasCallbacks = {
    getPendingPinKey: () => (pendingWire ? `${pendingWire.partId}::${pendingWire.pinId}` : null),
    onRotatePart: rotatePart,
    onMovePart: movePart,
    onRemovePart: removePart,
    onShowProperties: revealCircuitInspector,
    onClickPartPin: handlePinClick,
    onConnectBoardPin: connectPinToBoard,
    onConnectPartPin: connectTwoPartPins,
    onConnectModulePin: connectModulePin,
    onDeleteWire: deleteWire,
    onCommitWaypoints: setWireRoute,
    onCommitModuleWaypoints: moduleWires.setWaypoints
  };

  const drawCanvas = (): void => { drawWires = renderCircuitWorkbenchLayer(getCircuit(), canvasCallbacks); };

  function renderPartsList(doc: CircuitDocument | null): void {
    const panel = $('#circuitCatalogPanel') as HTMLElement | null;
    showCatalogSwitch(catalogSource, scope);
    ($('#modulesCatalogBody') as HTMLElement | null)?.classList.toggle('hidden', catalogSource === 'circuit');
    panel?.classList.toggle('hidden', catalogSource !== 'circuit');
    if (!panel || catalogSource !== 'circuit') return;
    setHtml(panel, renderCircuitPalettePanelHtml(doc, activeCategory, scope));
    bindCircuitPaletteEvents(panel, {
      onSelectCategory: (cat) => {
        activeCategory = cat;
        redraw();
      },
      onAddPart: (partDefId: string, ev: MouseEvent) => {
        appBus.emit('placement:request', {
          kind: 'discrete', id: partDefId, quick: ev.shiftKey, input: placementInputFor(ev), mobile: isMobileShell()
        });
      }
    });
    markPlacementSource();
  }

  function renderStage(board: BoardProfile, doc: CircuitDocument | null): void {
    const stageSwitch = $('#hwStageModeSwitch') as HTMLElement | null;
    const schematic = $('#hwSchematicOverlay') as HTMLElement | null;
    // The short power list starts without a schematic; it comes with the first part.
    const hasStageSwitch = scope === 'full' || Boolean(doc?.parts.length);
    if (!hasStageSwitch) stageMode = 'workbench';
    stageSwitch?.classList.toggle('hidden', !hasStageSwitch);
    stageSwitch?.querySelectorAll<HTMLElement>('[data-hw-stage]').forEach((b) => {
      const active = b.dataset.hwStage === stageMode;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });
    schematic?.classList.toggle('hidden', stageMode !== 'schematic');
    if (schematic && stageMode === 'schematic') {
      renderHardwareSchematicOverlay(schematic, board, doc, canvasSelection.partId(), meterState, redraw);
    }
  }

  function renderInspector(derived: DerivedWorkspace): void {
    const { board, supplies } = derived;
    const slot = $('#circuitInspectorSlot') as HTMLElement | null;
    if (!slot) return;
    const content = renderCircuitInspectorHtml(state, supplies, shownPartId, canvasCallbacks.getPendingPinKey());
    slot.classList.toggle('hidden', !content);
    if (!content) {
      slot.innerHTML = '';
      return;
    }
    setHtml(slot, content);
    bindCircuitInspectorEvents(slot, {
      onSelectPart: selectPart,
      onUpdatePartParams: (partId, patch) => edit((d) => updateDiscretePartParams(d, partId, patch)),
      onAssignPinNet: (partId, pinId, target) => edit((d) => assignPartPinNet(d, board, partId, pinId, target)),
      onStartWireFromPin: (partId, pinId, ev) => {
        handlePinClick(partId, pinId, placementInputFor(ev) === 'touch');
        appBus.emit('ui:showBoard'); // the second pin is on the canvas; phones show one panel at a time
      },
      onRemovePart: removePart,
      ...createSupplyActions(state, derived, commit),
      onOpenHolderCard: measureHolder,
      onOpenShield: () => appBus.emit('workspace:open', { workspaceId: 'shield' })
    });
  }

  function renderAll(derived: DerivedWorkspace): void {
    lastDerived = derived;
    const doc = getCircuit();
    shownPartId = canvasSelection.partId() ?? shownPartId;
    if (pendingWire && !findPart(pendingWire.partId)) pendingWire = null;

    renderPartsList(doc);
    renderStage(derived.board, doc);
    drawCanvas();
    syncPendingWire();
    renderInspector(derived);
  }

  bindPage();
  return {
    sync(derived: DerivedWorkspace, nextScope: CircuitUiScope): void {
      scope = nextScope;
      renderAll(derived);
    },
    drawCanvas(): void {
      if (lastDerived) drawCanvas();
    },
    setDisabled(): void {
      if (getPlacementSnapshot()?.kind === 'discrete') cancelPlacement();
      catalogSource = 'modules';
      stageMode = 'workbench';
      pendingWire = null;
      setPendingLink(null);
      if (canvasSelection.get() && !canvasSelection.moduleId()) canvasSelection.set(null);
      lastDerived = null;
      drawWires = () => {};
      hideCircuitSlots();
    },
    onLocaleChange: redraw
  };
}
