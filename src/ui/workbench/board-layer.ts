// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// PCB SVG Mounting, Carrier Synchronization, Onboard Hit Targets & Live Pin Status Layer
import { SVG_NS } from '../../core/constants';
import { html } from '../../core/html';
import { state } from '../../store/state';
import { $, must } from '../dom-utils';
import { getCompDef } from '../../core/hardware';
import { buildBreadboardBaseLayer } from './breadboard-svg';
import { buildCarrierBreadboardLayer } from './carrier-breadboard-svg';
import { boardToMaster, getRotatedBoxBounds } from '../../core/routing';
import { boardOf, carrierOf, getBoardGeometry } from '../../boards';
import { t, tOnboard } from '../../i18n/index';
import { projectStore } from '../../store';
import { canvasSelection } from '../../store/canvas-selection';
import { canvasDrags } from './canvas-drag';
import { findCard } from './canvas-drawing';
import { isClickIgnored } from './click-guard';
import { createSvgEl, getBoardPicture, getOnboardFlashRect } from './shared';
import { panToComponent, refreshTouchHitSizes } from './layout';
import { setTouchTarget } from '../input/touch-model';
import { bindCanvasInfo } from './info-tip';
import { bindBoardPinInfo } from './pin-info';
import { onboardBlockedText } from '../onboard-text';
import type { BoardProfile, DerivedWorkspace, FlashTargetOptions } from '../../types';
import { toggleDipSwitch, toggleOnboardComponent } from '../../store/project';

export function mountBoardSvg(svgText: string): void {
  const board = boardOf(state);
  const geom = getBoardGeometry(state);
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const svgRoot = doc.documentElement;
  const mount = must<SVGGElement>('#boardMount');
  mount.innerHTML = '';
  mount.setAttribute('transform', `translate(${geom.tx}, ${geom.ty}) scale(${geom.scale})`);

  const styleEl = svgRoot.querySelector('style');
  if (styleEl) mount.appendChild(document.importNode(styleEl, true));

  const carrierBaseG = document.createElementNS(SVG_NS, 'g');
  carrierBaseG.setAttribute('id', 'kcomp-carrier-base');
  const carrierActiveG = document.createElementNS(SVG_NS, 'g');
  carrierActiveG.setAttribute('id', 'kcomp-carrier-active');
  mount.appendChild(carrierBaseG);
  mount.appendChild(carrierActiveG);
  buildCarrierBreadboardLayer(state, carrierBaseG);

  const boardGroup = svgRoot.querySelector('#kcomp-board-root');
  if (!boardGroup) throw new Error(`The picture of ${board.id} has no #kcomp-board-root`);
  const imported = document.importNode(boardGroup, true);
  mount.appendChild(imported);

  imported.querySelectorAll('.kcomp-pin-hit').forEach((hit: Element) => {
    bindBoardPinInfo(hit, hit.getAttribute('data-pin') || '');
  });

  imported.querySelectorAll('[data-dip]').forEach((el: Element) => {
    const toggle = (): void => toggleDipSwitch(parseInt(el.getAttribute('data-dip') || '0', 10));
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      toggle();
    });
    setTouchTarget(el, { key: 'dip', direct: () => { toggle(); return true; } });
  });

  // Inject permanent breadboard internal-connection visual layer right before #kcomp-pin-highlights
  const pinHl = imported.querySelector('#kcomp-pin-highlights');
  const bbBaseG = document.createElementNS(SVG_NS, 'g');
  bbBaseG.setAttribute('id', 'kcomp-breadboard-base');
  const bbRailsG = document.createElementNS(SVG_NS, 'g');
  bbRailsG.setAttribute('id', 'kcomp-breadboard-rails');
  // Interactive Onboard PCB Hit Layer (allows clicking OLED, Joystick, LED, Pot, Buttons, Buzzer, HC-SR04, Wireless directly on PCB)
  const obHitG = document.createElementNS(SVG_NS, 'g');
  obHitG.setAttribute('id', 'kcomp-onboard-hit-layer');
  const obZones = board.onboardZones || [];
  for (const z of obZones) {
    const r = document.createElementNS(SVG_NS, 'rect');
    r.setAttribute('class', 'ob-pcb-hit');
    r.setAttribute('data-ob-hit', z.id);
    r.setAttribute('x', String(z.x));
    r.setAttribute('y', String(z.y));
    r.setAttribute('width', String(z.w));
    r.setAttribute('height', String(z.h));
    r.setAttribute('rx', String(z.rx));
    r.setAttribute('style', `--ob-accent:${z.accent}`);
    r.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!isClickIgnored() && !canvasDrags.active) toggleOnboardComponent(z.id);
    });
    bindCanvasInfo(r, (touch) => {
      const { board: current, onboardStates } = projectStore.getDerived();
      const obDef = current.onboardPeripherals.find((o) => o.id === z.id);
      if (!obDef) return null;
      const obState = onboardStates[obDef.id];
      const hint = obState.isOn
        ? t(touch ? 'touch.zoneDisable' : 'onboard.pcbClickDisable')
        : t(touch ? 'touch.zoneEnable' : 'onboard.pcbClickEnable');
      const status = obState.isBlocked
        ? onboardBlockedText(current, obDef, obState)
        : html`<span class="tip-accent">${hint}</span>`;
      return { html: html`<strong>${tOnboard(current, obDef, 'name')}</strong> (${obDef.pinInfo || ''})<br>${status}` };
    }, { key: `zone:${z.id}`, activate: () => toggleOnboardComponent(z.id) });
    obHitG.appendChild(r);
  }

  // Passive Board Highlight Anchors (e.g. USB-Serial / UART connectors — hover & code-click flash only, never toggled)
  const anchorG = document.createElementNS(SVG_NS, 'g');
  anchorG.setAttribute('id', 'kcomp-board-anchors-layer');
  for (const anchor of (board.boardAnchors || [])) {
    for (const rect of anchor.rects) {
      const r = document.createElementNS(SVG_NS, 'rect');
      r.setAttribute('class', rect.secondary ? 'board-anchor-hit is-secondary' : 'board-anchor-hit');
      r.setAttribute('data-board-anchor', anchor.id);
      r.setAttribute('x', String(rect.x));
      r.setAttribute('y', String(rect.y));
      r.setAttribute('width', String(rect.w));
      r.setAttribute('height', String(rect.h));
      r.setAttribute('rx', String(rect.rx ?? 4));
      r.setAttribute('style', `--anchor-accent:${anchor.accent}`);
      if (anchor.labelKey || anchor.descKey || anchor.label || anchor.desc) {
        bindCanvasInfo(r, () => {
          const title = anchor.labelKey ? t(anchor.labelKey) : (anchor.label || '');
          const desc = anchor.descKey ? t(anchor.descKey) : (anchor.desc || '');
          return { html: html`${title && html`<strong>${title}</strong>`}${title && desc && html`<br>`}${desc}` };
        }, { key: `anchor:${anchor.id}` });
      }
      anchorG.appendChild(r);
    }
  }

  if (pinHl && pinHl.parentNode) {
    pinHl.parentNode.insertBefore(bbBaseG, pinHl);
    pinHl.parentNode.insertBefore(bbRailsG, pinHl);
    pinHl.parentNode.insertBefore(obHitG, pinHl);
    pinHl.parentNode.insertBefore(anchorG, pinHl);
  } else {
    imported.appendChild(bbBaseG);
    imported.appendChild(bbRailsG);
    imported.appendChild(obHitG);
    imported.appendChild(anchorG);
  }
  buildBreadboardBaseLayer(board, bbBaseG);
  refreshTouchHitSizes(); // #86: pin hit areas ≥ 24 px on screen in the mobile class
}

export function syncCarrierVisuals() {
  const geom = getBoardGeometry(state);
  const mount = $<SVGGElement>('#boardMount');
  if (mount) {
    mount.setAttribute('transform', `translate(${geom.tx}, ${geom.ty}) scale(${geom.scale})`);
  }
  const carrierBaseG = document.querySelector<SVGGElement>('#kcomp-carrier-base');
  if (carrierBaseG) buildCarrierBreadboardLayer(state, carrierBaseG);
  const carrierActiveG = document.querySelector<SVGGElement>('#kcomp-carrier-active');
  if (carrierActiveG && !carrierOf(state)) {
    carrierActiveG.innerHTML = '';
  }
  refreshTouchHitSizes(); // #86: the board scale changed, so did the on-screen pin size
}

let hoveredHwId: string | null = null;

export function setHwHover(hwId: string | null): void {
  const svg = $<SVGSVGElement>('#masterSvg');
  if (!svg) return;
  const norm = hwId === 'oled_grid' ? 'onboard_oled' : (hwId || null);
  if (hoveredHwId === norm) return;
  hoveredHwId = norm;

  svg.querySelectorAll('.hw-hl').forEach((el: Element) => el.classList.remove('hw-hl'));
  if (!norm) {
    svg.classList.remove('hw-hovering');
    return;
  }

  let matched = false;
  if (norm.startsWith('onboard_')) {
    const board = getBoardPicture();
    const obHl = board?.querySelector(`#ob-hl-${norm}`);
    const obHit = board?.querySelector(`[data-ob-hit="${norm}"]`);
    if (obHl) { obHl.classList.add('hw-hl'); matched = true; }
    if (obHit) { obHit.classList.add('hw-hl'); matched = true; }
  } else if (norm.startsWith('board_')) {
    getBoardPicture()?.querySelectorAll(`[data-board-anchor="${norm}"]`).forEach((el: Element) => {
      el.classList.add('hw-hl');
      matched = true;
    });
  } else {
    // Match either exact instanceId or all active instances of compId
    const instIds = state.active.some((i) => i.instanceId === norm)
      ? [norm]
      : state.active.filter((i) => i.compId === norm).map((i) => i.instanceId);
    for (const id of instIds) {
      svg.querySelectorAll(`[data-inst-id="${id}"]`).forEach((el: Element) => {
        el.classList.add('hw-hl');
        matched = true;
      });
    }
  }
  svg.classList.toggle('hw-hovering', matched);
}

let flashTimer: ReturnType<typeof setTimeout> | null = null;

export function flashTarget(opts: FlashTargetOptions = {}): void {
  const svg = $<SVGSVGElement>('#masterSvg');
  if (!svg) return;
  const board = boardOf(state);
  if (opts.instanceId && opts.panIfOffscreen) {
    panToComponent(opts.instanceId);
  }
  svg.querySelectorAll('.hw-flash-group').forEach((n: Element) => n.remove());
  if (flashTimer !== null) clearTimeout(flashTimer);

  const g = document.createElementNS(SVG_NS, 'g');
  g.setAttribute('class', 'hw-flash-group');
  g.setAttribute('pointer-events', 'none');

  if (opts.instanceId) {
    const entry = findCard(opts.instanceId);
    if (entry) {
      const rb = getRotatedBoxBounds(entry.box, entry.box.inst.rotation || 0);
      const r = document.createElementNS(SVG_NS, 'rect');
      r.setAttribute('x', (rb.minX - 6).toFixed(1));
      r.setAttribute('y', (rb.minY - 6).toFixed(1));
      r.setAttribute('width', (rb.maxX - rb.minX + 12).toFixed(1));
      r.setAttribute('height', (rb.maxY - rb.minY + 12).toFixed(1));
      r.setAttribute('rx', '13');
      r.setAttribute('class', 'hw-flash-ring');
      g.appendChild(r);
    }
  }
  const obFlash = opts.onboardId ? getOnboardFlashRect(board, opts.onboardId) : null;
  if (obFlash) {
    const b = obFlash;
    const tl = boardToMaster(state, b.x, b.y);
    const br = boardToMaster(state, b.x + b.w, b.y + b.h);
    const r = document.createElementNS(SVG_NS, 'rect');
    r.setAttribute('x', (tl.x - 5).toFixed(1));
    r.setAttribute('y', (tl.y - 5).toFixed(1));
    r.setAttribute('width', (br.x - tl.x + 10).toFixed(1));
    r.setAttribute('height', (br.y - tl.y + 10).toFixed(1));
    r.setAttribute('rx', '8');
    r.setAttribute('class', 'hw-flash-ring');
    g.appendChild(r);
  }
  if (opts.boardAnchorId) {
    const anchor = (board.boardAnchors || []).find((a) => a.id === opts.boardAnchorId);
    const primaryRects = anchor ? anchor.rects.filter((rect) => !rect.secondary) : [];
    for (const b of primaryRects) {
      const tl = boardToMaster(state, b.x, b.y);
      const br = boardToMaster(state, b.x + b.w, b.y + b.h);
      const r = document.createElementNS(SVG_NS, 'rect');
      r.setAttribute('x', (tl.x - 5).toFixed(1));
      r.setAttribute('y', (tl.y - 5).toFixed(1));
      r.setAttribute('width', (br.x - tl.x + 10).toFixed(1));
      r.setAttribute('height', (br.y - tl.y + 10).toFixed(1));
      r.setAttribute('rx', '8');
      r.setAttribute('class', 'hw-flash-ring');
      g.appendChild(r);
    }
  }
  const raw = opts.pinId ? board.pins[opts.pinId] : null;
  if (raw) {
    const pt = boardToMaster(state, raw.x, raw.y);
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('cx', pt.x.toFixed(1));
    c.setAttribute('cy', pt.y.toFixed(1));
    c.setAttribute('r', '14');
    c.setAttribute('class', 'hw-flash-ring is-amber');
    g.appendChild(c);
  }
  if (opts.dipNum && opts.dipNum >= 1 && opts.dipNum <= 8) {
    const dx = 335 + (opts.dipNum - 1) * 10;
    const tl = boardToMaster(state, dx - 3, 228);
    const br = boardToMaster(state, dx + 9, 250);
    const r = document.createElementNS(SVG_NS, 'rect');
    r.setAttribute('x', tl.x.toFixed(1));
    r.setAttribute('y', tl.y.toFixed(1));
    r.setAttribute('width', (br.x - tl.x).toFixed(1));
    r.setAttribute('height', (br.y - tl.y).toFixed(1));
    r.setAttribute('rx', '4');
    r.setAttribute('class', 'hw-flash-ring is-amber');
    g.appendChild(r);
  }

  if (g.childNodes.length) {
    svg.appendChild(g);
    flashTimer = setTimeout(() => { g.remove(); }, 1450);
  }
}

/** A pin that takes no wire: the board needs it itself, or one of its parts has it. */
const TAKEN_PIN = {
  blocked: { ring: '#ef4444', cross: '#fecaca', fill: 'rgba(127, 29, 29, 0.72)' },
  onboard: { ring: '#f59e0b', cross: '#fde68a', fill: 'rgba(120, 53, 15, 0.68)' }
} as const;

type At = Readonly<{ x: number; y: number }>;
const pinRing = ({ x, y }: At, attrs: Record<string, string>): SVGElement => createSvgEl('circle', { cx: x, cy: y, ...attrs });

function takenPinMarks(pt: At, by: keyof typeof TAKEN_PIN): SVGElement[] {
  const { ring, cross, fill } = TAKEN_PIN[by];
  const [left, right] = [(pt.x - 1.9).toFixed(1), (pt.x + 1.9).toFixed(1)];
  const [top, bottom] = [(pt.y - 1.9).toFixed(1), (pt.y + 1.9).toFixed(1)];
  return [
    pinRing(pt, { r: '4.1', fill, stroke: ring, 'stroke-width': '1.2', 'pointer-events': 'none' }),
    createSvgEl('path', {
      d: `M ${left} ${top} L ${right} ${bottom} M ${right} ${top} L ${left} ${bottom}`,
      stroke: cross, 'stroke-width': '1.25', 'stroke-linecap': 'round', 'pointer-events': 'none'
    })
  ];
}

const wantedPinMark = (pt: At): SVGElement =>
  pinRing(pt, { r: '6.8', fill: 'none', stroke: '#fbbf24', 'stroke-dasharray': '2.5,2', class: 'pin-needs-free' });

const freePinMark = (pt: At): SVGElement => pinRing(pt, {
  r: '3.8', fill: 'rgba(34, 197, 94, 0.14)', stroke: '#22c55e', 'stroke-width': '1.3', opacity: '0.88', 'pointer-events': 'none'
});

/** Which pins are free, and what has the others. A pin with the wire of a module gets its dot from `modulePinDots()`. */
function pinStatusMarks({ board, pinOccupancy, pendingPins }: DerivedWorkspace): SVGElement[] {
  const wantedPins = new Set(pendingPins.flatMap((pp) => pp.eligibleOnboard.map((c) => c.id)));
  return Object.entries(board.pins).flatMap(([bpId, pt]) => {
    if (!pt.signalPin) return [];
    const { claim, onboard, isFree } = pinOccupancy[bpId];
    if (claim) return [];
    if (pt.blocked) return takenPinMarks(pt, 'blocked');
    if (onboard) return [...takenPinMarks(pt, 'onboard'), ...(wantedPins.has(bpId) ? [wantedPinMark(pt)] : [])];
    return isFree ? [freePinMark(pt)] : [];
  });
}

/** The ends of the module wires. Those of the selected module stand out. */
function modulePinDots(board: BoardProfile): SVGElement[] {
  const selectedId = canvasSelection.moduleId();
  return state.active.flatMap((inst) => {
    const def = getCompDef(inst.compId);
    if (!def || def.onboardWirelessSlot) return [];
    const isFocused = !selectedId || selectedId === inst.instanceId;
    return def.pins.flatMap((p) => {
      const pt = board.pins[inst.pinMap[p.id] ?? ''];
      return pt ? [pinRing(pt, {
        r: isFocused ? '3.4' : '2.4', fill: p.color || '#38bdf8', stroke: '#ffffff', 'stroke-width': isFocused ? '1.1' : '0.6',
        opacity: isFocused ? '0.95' : '0.35', 'pointer-events': 'none'
      })] : [];
    });
  });
}

export function updateBoardSvgState(derived: DerivedWorkspace): void {
  const boardEl = getBoardPicture();
  if (!boardEl) return;

  for (const d of derived.dipStates) {
    const slider = boardEl.querySelector(`#dip-s1-${d.id}`);
    slider?.setAttribute('y', d.on ? '0.5' : '7.5');
    slider?.setAttribute('fill', d.on ? '#ffffff' : (d.forcedOff ? '#fde047' : '#fca5a5'));
  }
  for (const [id, { isOn }] of Object.entries(derived.onboardStates)) boardEl.querySelector(`#ob-hl-${id}`)?.classList.toggle('active', isOn);

  boardEl.querySelector('#kcomp-pin-highlights')?.replaceChildren(...pinStatusMarks(derived), ...modulePinDots(derived.board));
}
