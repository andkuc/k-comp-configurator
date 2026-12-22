// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// PCB SVG Mounting, Carrier Synchronization, Onboard Hit Targets & Live Pin Status Layer
import { SVG_NS } from '../../core/constants';
import { state, escapeHtml, getActiveOnboardDefs } from '../../core/state';
import { $ } from '../dom-utils';
import {
  getCompDef, getDisplayLabel, getExternalPinClaims, getOnboardPinUsage,
  getPendingPins, toggleDipSwitch, toggleOnboardComponent, computeDipStates
} from '../../core/hardware';
import { buildBreadboardBaseLayer } from './breadboard-svg';
import { buildCarrierBreadboardLayer } from './carrier-breadboard-svg';
import { boardToMaster, getRotatedBoxBounds } from '../../core/routing';
import { getActiveBoard, getBoardGeometry, getOnboardDipIds, isBoardCarrierActive } from '../../boards';
import { t, tOnboard } from '../../i18n/index';
import { getOnboardFlashRect } from './shared';
import { panToComponent, refreshTouchHitSizes } from './layout';
import { appBus } from '../../store/bus';
import type { DipSwitchState, FlashTargetOptions } from '../../types';

export function mountBoardSvg(svgText: string): void {
  const board = getActiveBoard();
  const geom = getBoardGeometry(board);
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const svgRoot = doc.documentElement;
  const mount = $('#boardMount');
  mount.innerHTML = '';
  mount.setAttribute('transform', `translate(${geom.tx}, ${geom.ty}) scale(${geom.scale})`);

  const styleEl = svgRoot.querySelector<any>('style');
  if (styleEl) mount.appendChild(document.importNode(styleEl, true));

  const carrierBaseG = document.createElementNS(SVG_NS, 'g');
  carrierBaseG.setAttribute('id', 'kcomp-carrier-base');
  const carrierActiveG = document.createElementNS(SVG_NS, 'g');
  carrierActiveG.setAttribute('id', 'kcomp-carrier-active');
  mount.appendChild(carrierBaseG);
  mount.appendChild(carrierActiveG);
  buildCarrierBreadboardLayer(carrierBaseG);

  const boardGroup = svgRoot.querySelector<any>('#kcomp-board-root');
  const imported = document.importNode(boardGroup, true);
  mount.appendChild(imported);
  state.boardSvgEl = imported;

  imported.querySelectorAll('.kcomp-pin-hit').forEach((hit: Element) => {
    const pinId = hit.getAttribute('data-pin') || '';
    hit.addEventListener('mouseenter', (e: any) => { if (!state.dragWire && !state.dragComp && !state.rotateComp) appBus.emit('tooltip:showPin', { pinId, ev: e }); });
    hit.addEventListener('mousemove', (e: any) => { if (!state.dragWire && !state.dragComp && !state.rotateComp) appBus.emit('tooltip:move', { ev: e }); });
    hit.addEventListener('mouseleave', () => appBus.emit('tooltip:hide'));
  });

  imported.querySelectorAll('[data-dip]').forEach((el: Element) => {
    el.addEventListener('click', (e: any) => {
      e.stopPropagation();
      toggleDipSwitch(parseInt(el.getAttribute('data-dip') || '0', 10));
    });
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
    r.addEventListener('click', (e: any) => {
      e.stopPropagation();
      if (state.suppressClick || state.dragWire || state.dragComp || state.rotateComp) return;
      toggleOnboardComponent(z.id);
    });
    r.addEventListener('mouseenter', (e: any) => {
      if (state.dragWire || state.dragComp || state.rotateComp) return;
      const dipStates = computeDipStates();
      const obDef = getActiveOnboardDefs().find((o) => o.id === z.id);
      if (obDef) {
        const dipIds = getOnboardDipIds(obDef);
        const dips = dipIds.map((id) => dipStates.find((d) => d.id === id)).filter((d): d is DipSwitchState => Boolean(d));
        const blockedDip = dips.find((d) => d.forcedOff);
        const blocked = Boolean(blockedDip);
        const isOn = dips.length ? (!blocked && dips.some((d) => d.on)) : Boolean(state.onboard[obDef.id]);
        const status = blocked
          ? escapeHtml(obDef.isWirelessSlot ? t('onboard.wirelessBlocked') : t('onboard.disabledReason', { name: tOnboard(obDef, 'name'), reason: blockedDip?.reason || '' }))
          : `<span class="tip-accent">${escapeHtml(isOn ? t('onboard.pcbClickDisable') : t('onboard.pcbClickEnable'))}</span>`;
        appBus.emit('tooltip:showCustom', { html: `<strong>${escapeHtml(tOnboard(obDef, 'name'))}</strong> (${escapeHtml(obDef.pinInfo || '')})<br>${status}`, ev: e });
      }
    });
    r.addEventListener('mousemove', (e: any) => {
      if (!state.dragWire && !state.dragComp && !state.rotateComp) appBus.emit('tooltip:move', { ev: e });
    });
    r.addEventListener('mouseleave', () => appBus.emit('tooltip:hide'));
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
        r.addEventListener('mouseenter', (e: any) => {
          if (state.dragWire || state.dragComp || state.rotateComp) return;
          const rawTitle = anchor.labelKey ? t(anchor.labelKey) : (anchor.label || '');
          const rawDesc = anchor.descKey ? t(anchor.descKey) : (anchor.desc || '');
          const title = rawTitle ? `<strong>${escapeHtml(rawTitle)}</strong>` : '';
          const desc = rawDesc ? `${title ? '<br>' : ''}${escapeHtml(rawDesc)}` : '';
          appBus.emit('tooltip:showCustom', { html: `${title}${desc}`, ev: e });
        });
        r.addEventListener('mousemove', (e: any) => {
          if (!state.dragWire && !state.dragComp && !state.rotateComp) appBus.emit('tooltip:move', { ev: e });
        });
        r.addEventListener('mouseleave', () => appBus.emit('tooltip:hide'));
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
  buildBreadboardBaseLayer(bbBaseG);
  refreshTouchHitSizes(); // #86: pin hit areas ≥ 24 px on screen in the mobile class
}

export function syncCarrierVisuals() {
  const board = getActiveBoard();
  const geom = getBoardGeometry(board, state.carrierEnabled);
  const mount = $('#boardMount');
  if (mount) {
    mount.setAttribute('transform', `translate(${geom.tx}, ${geom.ty}) scale(${geom.scale})`);
  }
  const carrierBaseG = document.querySelector<SVGGElement>('#kcomp-carrier-base');
  if (carrierBaseG) buildCarrierBreadboardLayer(carrierBaseG);
  const carrierActiveG = document.querySelector<SVGGElement>('#kcomp-carrier-active');
  if (carrierActiveG && !isBoardCarrierActive(board, state.carrierEnabled)) {
    carrierActiveG.innerHTML = '';
  }
  refreshTouchHitSizes(); // #86: the board scale changed, so did the on-screen pin size
}

export function setHwHover(hwId: string | null): void {
  const svg = $('#masterSvg');
  if (!svg) return;
  const norm = hwId === 'oled_grid' ? 'onboard_oled' : (hwId || null);
  if (state.hoveredHwId === norm) return;
  state.hoveredHwId = norm;

  svg.querySelectorAll('.hw-hl').forEach((el: Element) => el.classList.remove('hw-hl'));
  if (!norm) {
    svg.classList.remove('hw-hovering');
    return;
  }

  let matched = false;
  if (norm.startsWith('onboard_')) {
    const obHl = state.boardSvgEl?.querySelector<any>(`#ob-hl-${norm}`);
    const obHit = state.boardSvgEl?.querySelector<any>(`[data-ob-hit="${norm}"]`);
    if (obHl) { obHl.classList.add('hw-hl'); matched = true; }
    if (obHit) { obHit.classList.add('hw-hl'); matched = true; }
  } else if (norm.startsWith('board_')) {
    state.boardSvgEl?.querySelectorAll(`[data-board-anchor="${norm}"]`).forEach((el: Element) => {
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
  const svg = $('#masterSvg');
  if (!svg) return;
  if (opts.instanceId && opts.panIfOffscreen) {
    panToComponent(opts.instanceId);
  }
  svg.querySelectorAll('.hw-flash-group').forEach((n: Element) => n.remove());
  if (flashTimer !== null) clearTimeout(flashTimer);

  const g = document.createElementNS(SVG_NS, 'g');
  g.setAttribute('class', 'hw-flash-group');
  g.setAttribute('pointer-events', 'none');

  if (opts.instanceId) {
    const entry = (state.placedEntries || []).find((e) => e.box.inst.instanceId === opts.instanceId);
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
  const obFlash = opts.onboardId ? getOnboardFlashRect(opts.onboardId) : null;
  if (obFlash) {
    const b = obFlash;
    const tl = boardToMaster(b.x, b.y);
    const br = boardToMaster(b.x + b.w, b.y + b.h);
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
    const anchor = (getActiveBoard()?.boardAnchors || []).find((a) => a.id === opts.boardAnchorId);
    const primaryRects = anchor ? anchor.rects.filter((rect) => !rect.secondary) : [];
    for (const b of primaryRects) {
      const tl = boardToMaster(b.x, b.y);
      const br = boardToMaster(b.x + b.w, b.y + b.h);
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
  if (opts.pinId && getActiveBoard()?.pins?.[opts.pinId]) {
    const raw = getActiveBoard().pins[opts.pinId];
    const pt = boardToMaster(raw.x, raw.y);
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('cx', pt.x.toFixed(1));
    c.setAttribute('cy', pt.y.toFixed(1));
    c.setAttribute('r', '14');
    c.setAttribute('class', 'hw-flash-ring is-amber');
    g.appendChild(c);
  }
  if (opts.dipNum && opts.dipNum >= 1 && opts.dipNum <= 8) {
    const dx = 335 + (opts.dipNum - 1) * 10;
    const tl = boardToMaster(dx - 3, 228);
    const br = boardToMaster(dx + 9, 250);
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

export function updateBoardSvgState(dipStates: ReadonlyArray<DipSwitchState>): void {
  const boardEl = state.boardSvgEl;
  if (!boardEl) return;

  const dipById: Record<number, DipSwitchState> = {};
  for (const d of dipStates) {
    dipById[d.id] = d;
    const slider = boardEl.querySelector<any>(`#dip-s1-${d.id}`);
    if (!slider) continue;
    slider.setAttribute('y', d.on ? '0.5' : '7.5');
    slider.setAttribute('fill', d.on ? '#ffffff' : (d.forcedOff ? '#fde047' : '#fca5a5'));
  }

  const setObHl = (id: string, isOn: boolean): void => {
    const g = boardEl.querySelector<any>(`#ob-hl-${id}`);
    if (g) g.classList.toggle('active', !!isOn);
  };
  const board = getActiveBoard();
  for (const ob of getActiveOnboardDefs()) {
    const dipIds = getOnboardDipIds(ob);
    const dips = dipIds.map((id) => dipById[id]).filter((d): d is DipSwitchState => Boolean(d));
    const isOn = dips.length ? dips.some((d) => d.on) : Boolean(state.onboard[ob.id]);
    setObHl(ob.id, isOn);
  }

  const hl = boardEl.querySelector<any>('#kcomp-pin-highlights');
  if (!hl) return;
  hl.innerHTML = '';

  const extClaims = getExternalPinClaims();
  const obUsage = getOnboardPinUsage();

  const drawPinCross = (pt: { x: number; y: number }, ringCol: string, crossCol: string, fillCol: string): void => {
    const r = document.createElementNS(SVG_NS, 'circle');
    r.setAttribute('cx', String(pt.x));
    r.setAttribute('cy', String(pt.y));
    r.setAttribute('r', '4.1');
    r.setAttribute('fill', fillCol);
    r.setAttribute('stroke', ringCol);
    r.setAttribute('stroke-width', '1.2');
    r.setAttribute('pointer-events', 'none');
    hl.appendChild(r);

    const xPath = document.createElementNS(SVG_NS, 'path');
    xPath.setAttribute('d', `M ${(pt.x - 1.9).toFixed(1)} ${(pt.y - 1.9).toFixed(1)} L ${(pt.x + 1.9).toFixed(1)} ${(pt.y + 1.9).toFixed(1)} M ${(pt.x + 1.9).toFixed(1)} ${(pt.y - 1.9).toFixed(1)} L ${(pt.x - 1.9).toFixed(1)} ${(pt.y + 1.9).toFixed(1)}`);
    xPath.setAttribute('stroke', crossCol);
    xPath.setAttribute('stroke-width', '1.25');
    xPath.setAttribute('stroke-linecap', 'round');
    xPath.setAttribute('pointer-events', 'none');
    hl.appendChild(xPath);
  };

  const signalPins = Object.entries(board.pins).filter(([, meta]) => meta.signalPin).map(([id]) => id);
  for (const bpId of signalPins) {
    const pt = getActiveBoard().pins[bpId];
    if (!pt) continue;
    if (extClaims[bpId]) continue; // External connected wire dot drawn below

    if (pt.blocked) {
      drawPinCross(pt, '#ef4444', '#fecaca', 'rgba(127, 29, 29, 0.72)');
    } else if (obUsage[bpId]) {
      drawPinCross(pt, '#f59e0b', '#fde68a', 'rgba(120, 53, 15, 0.68)');
      const pendingNeed = getPendingPins().some((pp) => pp.eligibleOnboard.some((c) => c.id === bpId));
      if (pendingNeed) {
        const pulse = document.createElementNS(SVG_NS, 'circle');
        pulse.setAttribute('cx', String(pt.x));
        pulse.setAttribute('cy', String(pt.y));
        pulse.setAttribute('r', '6.8');
        pulse.setAttribute('fill', 'none');
        pulse.setAttribute('stroke', '#fbbf24');
        pulse.setAttribute('stroke-dasharray', '2.5,2');
        pulse.setAttribute('class', 'pin-needs-free');
        hl.appendChild(pulse);
      }
    } else {
      const freeRing = document.createElementNS(SVG_NS, 'circle');
      freeRing.setAttribute('cx', String(pt.x));
      freeRing.setAttribute('cy', String(pt.y));
      freeRing.setAttribute('r', '3.8');
      freeRing.setAttribute('fill', 'rgba(34, 197, 94, 0.14)');
      freeRing.setAttribute('stroke', '#22c55e');
      freeRing.setAttribute('stroke-width', '1.3');
      freeRing.setAttribute('opacity', '0.88');
      freeRing.setAttribute('pointer-events', 'none');
      hl.appendChild(freeRing);
    }
  }

  for (const inst of state.active) {
    const def = getCompDef(inst.compId);
    if (!def || def.onboardWirelessSlot) continue;
    const isFocused = !state.focusedId || state.focusedId === inst.instanceId;
    for (const p of def.pins) {
      const bpId = inst.pinMap[p.id];
      if (!bpId) continue;
      const pt = getActiveBoard().pins[bpId];
      if (!pt) continue;
      const c = document.createElementNS(SVG_NS, 'circle');
      c.setAttribute('cx', String(pt.x));
      c.setAttribute('cy', String(pt.y));
      c.setAttribute('r', isFocused ? '3.4' : '2.4');
      c.setAttribute('fill', p.color || '#38bdf8');
      c.setAttribute('stroke', '#ffffff');
      c.setAttribute('stroke-width', isFocused ? '1.1' : '0.6');
      c.setAttribute('opacity', isFocused ? '0.95' : '0.35');
      c.setAttribute('pointer-events', 'none');
      hl.appendChild(c);
    }
  }
}
