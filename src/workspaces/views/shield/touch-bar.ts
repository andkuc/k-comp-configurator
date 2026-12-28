// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shield Touch Overlay (#96): context bar with what the mouse does by right-click, double-click and keys, nudge pad, grip
// beside the selection and the crosshair for aiming. Lies over the canvas and is brought up to date after every redraw.
import { escapeHtml } from '../../../core/html';
import { computeRulerMetrics, countGroupSelectionItems, formatShieldCoordValue, formatShieldLength } from '../../../core/shield';
import type { ShieldInteractionController } from './interaction';
import { commitActiveDrawDraft, handleDrawToolRightClick, removeLastDraftPoint } from './interaction-draw';
import { NUDGE_STEPS, createNudge, nudgeStepUm, type NudgeStep } from './nudge';
import { bindNudgeButtons } from './nudge-pad';
import { kneeModeLabel } from './options-bar';
import type { ShieldRedraw } from './redraw';
import type { ShieldToolId } from './session-store';
import { getMovableSelection, type CanvasPoint, type ShieldMovable } from './touch-hits';
import { selectionActions, type ShieldTargetHost } from './touch-targets';
import { getShieldToolDef } from './tool-registry';

export interface ShieldTouchBarHost extends Pick<ShieldTargetHost, 'store' | 't' | 'refreshPanels' | 'drawCanvas' | 'zoomTo' | 'openSheet'> {
  readonly interaction: ShieldInteractionController;
  readonly draw: ShieldRedraw['draw'];
  readonly takeOver: ShieldRedraw['takeOver'];
  getSlot(): HTMLElement | null;
  getCanvas(): HTMLCanvasElement | null;
  /** Below the desktop width always, above it only while a finger is at work. */
  isShown(): boolean;
  isFingerActive(): boolean;
  /** Pixels at the lower edge that belong to the floating canvas controls. */
  getBottomInset(): number;
  /** Menus of what is selected, for the ⋯ button. */
  openSelectionActions(): void;
}

export interface ShieldTouchBar {
  sync(): void;
  showAim(at: CanvasPoint | null): void;
  getGripRect(): { x: number; y: number; w: number; h: number } | null;
  /** Ends a held arrow without moving anything. */
  reset(): void;
}

interface BarButton {
  /** The same button after a change, wherever it is then: it keeps the focus and its click (#140). */
  id: string;
  icon: string;
  label: string;
  run(): void;
  /** Shows the label next to the icon and stands out. */
  primary?: boolean;
  pressed?: boolean;
}

interface BarSpec {
  title: string;
  text: string;
  buttons: BarButton[];
}

const GRIP_PX = 44;
const GRIP_GAP_PX = 14;
/** Room the context bar takes at the lower edge. */
const BAR_PX = 60;
const PAD_PX = 148;

const HINT_KEYS: Partial<Record<ShieldToolId, string>> = {
  rotate: 'shield.hintTapPart',
  name: 'shield.hintTapPart',
  value: 'shield.hintTapPart',
  ripup: 'shield.hintRipup',
  group: 'shield.hintGroup',
  route: 'shield.hintRouteStart'
};

export function createShieldTouchBar(host: ShieldTouchBarHost): ShieldTouchBar {
  const { store, interaction, t } = host;
  const nudge = createNudge({
    store, transient: interaction.transient, dropDrag: interaction.dropDrag, cancelDrag: interaction.cancelDrag, drawCanvas: host.drawCanvas
  });
  let step: NudgeStep = 'grid';
  let padOpen = true;
  let padSide: { key: string; left: boolean } = { key: '', left: false };
  let aim: CanvasPoint | null = null;
  let grip: { x: number; y: number; w: number; h: number } | null = null;
  let buttons: BarButton[] = [];
  let releasePad: (() => void) | null = null;
  const bound = new WeakSet<HTMLElement>();

  /** A command, then everything around the canvas in its new state. */
  const act = (run: () => void) => (): void => { run(); host.refreshPanels(); };
  const coord = (sel: ShieldMovable): string => {
    const { dx, dy } = previewOffset();
    const { unit } = store;
    return `${formatShieldCoordValue(sel.xUm + dx, unit)} / ${formatShieldCoordValue(sel.yUm + dy, unit)} ${unit}`;
  };

  function previewOffset(): { dx: number; dy: number } {
    const { select, draw, tools } = interaction.transient;
    if (select.partDrag) {
      return { dx: select.partDrag.curXUm - select.partDrag.origXUm, dy: select.partDrag.curYUm - select.partDrag.origYUm };
    }
    const drag = draw.graphicDrag ?? tools.groupDrag;
    return { dx: drag?.dxUm ?? 0, dy: drag?.dyUm ?? 0 };
  }

  /** Like Escape: first what is being drawn, then the tool. */
  const cancel = (run: () => void): BarButton => ({ id: 'cancel', icon: '✕', label: t('placement.cancelShort'), run: act(run) });
  const endTool = (): BarButton => cancel(() => store.setToolMode('select'));
  const rotateCursor = (): BarButton => ({
    id: 'rotate', icon: '↻', label: t('action.rotate'), run: () => handleDrawToolRightClick(store, interaction.transient.draw, drawCallbacks)
  });
  const knee = (): BarButton => ({
    id: 'knee', icon: '⤷', label: `${t('shield.touchKnee')}: ${kneeModeLabel(store.kneeMode, t)}`, run: act(() => store.toggleKneeMode())
  });
  const undoPoint = (run: () => void): BarButton => ({ id: 'undo-point', icon: '⌫', label: t('shield.touchUndoPoint'), run: act(run) });
  const done = (run: () => void, id = 'done'): BarButton => ({ id, icon: '✓', label: t('shield.touchDone'), primary: true, run: act(run) });
  const drawCallbacks = {
    drawCanvas: host.drawCanvas, refreshPanels: host.refreshPanels, refreshHeader: host.refreshPanels, canUseTool: () => true
  };

  const draftSpec = (): BarSpec | null => {
    const { draw } = interaction.transient;
    if (store.astarPreview) {
      return {
        title: `A* · ${store.astarPreview.netLabel}`,
        text: store.astarPreview.tight.length > 0
          ? `⚠ ${t('shield.astarTight')}`
          : `${store.astarPreview.traces.length} seg · ${store.astarPreview.vias.length} via`,
        buttons: [
          { id: 'discard', icon: '✕', label: t('shield.astarCancel'), run: act(() => store.cancelDrafts()) },
          done(() => store.acceptAStarPreview(), 'accept')
        ]
      };
    }
    if (store.placingFootprintId) {
      return {
        title: t('shield.hintAim'),
        text: '',
        buttons: [
          { id: 'rotate', icon: '↻', label: t('action.rotate'), run: interaction.rotateGhost },
          cancel(() => { store.placingFootprintId = null; interaction.hideGhost(); })
        ]
      };
    }
    if (store.routeDraft) {
      return {
        title: store.routeDraft.netLabel,
        text: `${store.routeDraft.layer} · ${formatShieldLength(store.routeDraft.widthUm, store.unit)} · ${kneeModeLabel(store.kneeMode, t)}`,
        buttons: [
          undoPoint(() => store.removeLastRoutePoint()),
          knee(),
          { id: 'via', icon: '⊙', label: t('shield.touchVia'), run: act(() => store.dropViaAndFlipLayer()) },
          done(() => store.cancelDrafts())
        ]
      };
    }
    const { draft } = draw;
    if (!draft || draft.kind === 'place-ghost') return null;
    const points = draft.kind === 'polygon' || draft.kind === 'wire' ? draft.points.length : 0;
    const complete = points >= (draft.kind === 'polygon' ? 3 : 2);
    return {
      title: t(getShieldToolDef(draft.kind).labelKey),
      text: t('shield.hintAim'),
      buttons: [
        undoPoint(() => removeLastDraftPoint(draw)),
        ...(draft.kind === 'wire' ? [knee()] : []),
        complete
          ? done(() => commitActiveDrawDraft(store, draw, drawCallbacks))
          : cancel(() => { draw.draft = null; })
      ]
    };
  };

  const selectionSpec = (): BarSpec | null => {
    const sel = getMovableSelection(store);
    const part = store.getSelectedPart();
    const clear: BarButton = {
      id: 'deselect',
      icon: '✕',
      label: t('shield.touchDeselect'),
      run: act(() => { store.clearSelection(); store.clearGroupSelection(); })
    };
    const more: BarButton = { id: 'more', icon: '⋯', label: t('shield.touchActions'), run: host.openSelectionActions };
    if (sel) {
      const title = sel.kind === 'group'
        ? `${countGroupSelectionItems(store.groupSelection)} ${t('shield.groupSelectedCount')}`
        : part?.refDes ?? selectionActions(actionHost)?.title ?? '';
      return {
        title,
        text: coord(sel),
        buttons: [
          { id: 'pad', icon: '✥', label: t('shield.nudgeTitle'), pressed: padOpen, run: () => { padOpen = !padOpen; sync(); } },
          { id: 'zoom', icon: '⌖', label: t('shield.zoomToSelection'), run: () => host.zoomTo(sel.box) },
          more,
          clear
        ]
      };
    }
    if (part && store.toolMode !== 'name' && store.toolMode !== 'value') {
      return { title: part.refDes, text: part.locked ? t('shield.locked') : part.valueLabel, buttons: [more, clear] };
    }
    if (store.selectedTraceId || store.selectedViaId) {
      return { title: t(store.selectedTraceId ? 'shield.trace' : 'shield.toolVia'), text: '', buttons: [more, clear] };
    }
    if (store.getSelectedZone()) return { title: selectionActions(actionHost)?.title ?? '', text: '', buttons: [more, clear] };
    return null;
  };

  const toolSpec = (): BarSpec | null => {
    const tool = store.toolMode;
    if (tool === 'select') {
      return store.statusMessage
        ? { title: '', text: store.statusMessage, buttons: [{ id: 'close', icon: '✕', label: t('modal.close'), run: act(() => { store.statusMessage = null; }) }] }
        : null;
    }
    const m = tool === 'ruler' && store.lastRuler && !interaction.transient.tools.rulerDrag
      ? computeRulerMetrics(store.lastRuler.x1Um, store.lastRuler.y1Um, store.lastRuler.x2Um, store.lastRuler.y2Um)
      : null;
    const { unit } = store;
    return {
      title: t(getShieldToolDef(tool).labelKey),
      text: m
        ? `${formatShieldLength(m.distUm, unit)} · ΔX ${formatShieldCoordValue(m.dxUm, unit)} · ΔY ${formatShieldCoordValue(m.dyUm, unit)} · ${m.angleDeg}°`
        : store.statusMessage ?? t(HINT_KEYS[tool] ?? 'shield.hintAim'),
      buttons: [...(tool === 'text' || tool === 'svg' ? [rotateCursor()] : []), ...(tool === 'wire' || tool === 'route' ? [knee()] : []), endTool()]
    };
  };

  /** Selection actions only read the store here; the sheet itself is opened by the touch host. */
  const actionHost: ShieldTargetHost = { ...host, isOutlineArmed: () => false, armOutline: () => {} };

  const barHtml = (spec: BarSpec): string => `
    <div class="shield-touch-text"><strong>${escapeHtml(spec.title)}</strong><span>${escapeHtml(spec.text)}</span></div>
    ${spec.buttons.map((b) => `<button type="button" class="shield-touch-btn${b.primary ? ' is-primary' : ''}" data-touch-act="${b.id}"${b.pressed === undefined ? '' : ` aria-pressed="${b.pressed}"`} aria-label="${escapeHtml(b.label)}" title="${escapeHtml(b.label)}"><span aria-hidden="true">${b.icon}</span>${b.primary ? `<span>${escapeHtml(b.label)}</span>` : ''}</button>`).join('')}`;

  const padHtml = (): string => {
    const size = formatShieldLength(nudgeStepUm(store, step), store.unit);
    const arrow = (dx: number, dy: number, icon: string, key: string): string =>
      `<button type="button" class="shield-touch-btn" data-nudge="${dx},${dy}" aria-label="${escapeHtml(t(key))}">${icon}</button>`;
    return `
      ${arrow(0, -1, '▲', 'shield.nudgeUp')}
      ${arrow(-1, 0, '◀', 'shield.nudgeLeft')}
      <button type="button" class="shield-touch-btn shield-nudge-step" data-nudge-step aria-label="${escapeHtml(t('shield.nudgeStep', { step: size }))}">${escapeHtml(size)}</button>
      ${arrow(1, 0, '▶', 'shield.nudgeRight')}
      ${arrow(0, 1, '▼', 'shield.nudgeDown')}`;
  };

  /**
   * One child per element of the overlay, touched only when it changes: a held arrow must survive the redraws it causes, and
   * `draw()` alone writes the same content anew. While a button in it is pressed, nothing is drawn, so it is not noted either.
   */
  const place = (slot: HTMLElement, cls: string, html: string | null, attrs: Record<string, string> = {}): HTMLElement | null => {
    let el = slot.querySelector<HTMLElement>(`:scope > .${cls}`);
    if (html === null) {
      el?.remove();
      return null;
    }
    if (!el) {
      el = document.createElement('div');
      el.className = cls;
      for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
      slot.appendChild(el);
    }
    if (rendered.get(el) !== html && host.draw(el, html)) rendered.set(el, html);
    return el;
  };
  const rendered = new WeakMap<HTMLElement, string>();

  const bind = (slot: HTMLElement): void => {
    if (bound.has(slot)) return;
    bound.add(slot);
    slot.addEventListener('click', (e) => {
      const target = e.target as Element | null;
      const id = target?.closest<HTMLElement>('[data-touch-act]')?.dataset.touchAct;
      buttons.find((b) => b.id === id)?.run();
      if (target?.closest('[data-nudge-step]')) {
        step = NUDGE_STEPS[(NUDGE_STEPS.indexOf(step) + 1) % NUDGE_STEPS.length];
        sync();
      }
    });
    releasePad = bindNudgeButtons(slot, {
      move(dx, dy) {
        if (!nudge.active) host.takeOver(); // the step goes on from a typed X, and with a typed grid size (#147)
        return nudge.move(dx, dy, step);
      },
      commit: nudge.commit,
      cancel: nudge.cancel
    });
  };

  /** Beside the selection where nothing else lies: below, above, right, left. */
  const findGrip = (sel: ShieldMovable, w: number, h: number, padShown: boolean): typeof grip => {
    const { dx, dy } = previewOffset();
    const r = store.worldRectToScreenPx(sel.box.minX + dx, sel.box.minY + dy, sel.box.maxX + dx, sel.box.maxY + dy);
    const cx = r.x + r.w / 2 - GRIP_PX / 2;
    const cy = r.y + r.h / 2 - GRIP_PX / 2;
    const pad = padShown ? { x: padSide.left ? 0 : w - PAD_PX, y: h - BAR_PX - PAD_PX } : null;
    return [
      { x: cx, y: r.y + r.h + GRIP_GAP_PX },
      { x: cx, y: r.y - GRIP_GAP_PX - GRIP_PX },
      { x: r.x + r.w + GRIP_GAP_PX, y: cy },
      { x: r.x - GRIP_GAP_PX - GRIP_PX, y: cy }
    ].map((p) => ({ ...p, w: GRIP_PX, h: GRIP_PX })).find((p) =>
      p.x >= 0 && p.y >= 0 && p.x + GRIP_PX <= w && p.y + GRIP_PX <= h - BAR_PX &&
      !(pad && p.x + GRIP_PX > pad.x && p.x < pad.x + PAD_PX && p.y + GRIP_PX > pad.y)
    ) ?? null;
  };

  function sync(): void {
    const slot = host.getSlot();
    const cv = host.getCanvas();
    if (!slot || !cv) return;
    bind(slot);
    const shown = store.viewMode === '2d' && host.isShown();
    const w = cv.clientWidth;
    const h = cv.clientHeight - (shown ? host.getBottomInset() : 0);
    if (shown) slot.style.height = `${h}px`;

    const spec = shown ? draftSpec() ?? selectionSpec() ?? toolSpec() : null;
    buttons = spec?.buttons ?? [];
    place(slot, 'shield-touch-bar', spec && barHtml(spec), { role: 'toolbar', 'aria-label': t('shield.optionsBarLabel') });

    const sel = shown && !store.placingFootprintId && !store.routeDraft ? getMovableSelection(store) : null;
    const padShown = Boolean(sel && padOpen);
    const key = sel ? `${sel.kind}:${sel.kind === 'group' ? '' : sel.id}` : '';
    if (sel && key !== padSide.key) {
      // Not under the part; decided once per selection, the pad must not jump while it is in use
      const c = store.worldToScreenPx((sel.box.minX + sel.box.maxX) / 2, (sel.box.minY + sel.box.maxY) / 2);
      padSide = { key, left: c.x > w / 2 && c.y > h / 2 - BAR_PX };
    } else if (!sel) padSide = { key: '', left: false };
    const pad = place(slot, 'shield-nudge-pad', padShown ? padHtml() : null, { role: 'group', 'aria-label': t('shield.nudgeTitle') });
    pad?.classList.toggle('is-left', padSide.left);

    grip = sel && host.isFingerActive() ? findGrip(sel, w, h, padShown) : null;
    const gripEl = place(slot, 'shield-grip', grip && '✥', { 'aria-hidden': 'true' });
    if (gripEl && grip) gripEl.style.transform = `translate(${Math.round(grip.x)}px, ${Math.round(grip.y)}px)`;

    const aimEl = place(slot, 'shield-aim', shown && aim ? '' : null, { 'aria-hidden': 'true' });
    if (aimEl && aim) aimEl.style.transform = `translate(${Math.round(aim.x)}px, ${Math.round(aim.y)}px)`;
  }

  return {
    sync,
    showAim(at) {
      aim = at;
      sync();
    },
    getGripRect: () => grip,
    reset() {
      releasePad?.();
      aim = null;
    }
  };
}

