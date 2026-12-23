// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Auto-Wrapping 2-Row ONBOARD Peripheral Strip & DIP Switch Renderer
import { state, escapeHtml, getActiveOnboardDefs } from '../../core/state';
import { $ } from '../dom-utils';
import { getExternalPinClaims, toggleDipSwitch, toggleOnboardComponent } from '../../core/hardware';
import { t, tOnboard } from '../../i18n/index';
import { getActiveOnboardVariant, getOnboardDipIds } from '../../boards';
import { appBus } from '../../store/bus';
import { uiSessionStore } from '../../store/ui-session';
import type { DipSwitchState } from '../../types';

let onboardResizeObserver: ResizeObserver | null = null;
let onboardWrapRaf = 0;
let lastOnboardStripWidth = -1;

export function syncOnboardWrapLayout(force = false): void {
  const strip = $('#onboardStrip') as HTMLElement | null;
  if (!strip) return;
  const availW = Math.floor(strip.clientWidth);
  if (availW <= 0) {
    // Folded or on another panel: measure again once it shows, also at the same width as before.
    lastOnboardStripWidth = -1;
    return;
  }
  if (!force && availW === lastOnboardStripWidth) return;
  lastOnboardStripWidth = availW;

  const pills = Array.from(strip.querySelectorAll<HTMLElement>('.ob-pill'));
  const brk = strip.querySelector<HTMLElement>('.ob-row-break');
  if (!pills.length || !brk) return;

  const gap = 5;
  const widths = pills.map((p) => Math.ceil(p.getBoundingClientRect().width));
  const totalW = widths.reduce((sum, w) => sum + w, 0) + gap * (widths.length - 1);

  if (totalW <= availW) {
    brk.classList.add('hidden');
    return;
  }

  let bestIdx = -1;
  let bestMax = Infinity;
  let r1 = 0;
  for (let i = 1; i < pills.length; i++) {
    r1 += widths[i - 1] + (i > 1 ? gap : 0);
    let r2 = 0;
    for (let j = i; j < pills.length; j++) {
      r2 += widths[j] + (j > i ? gap : 0);
    }
    const maxW = Math.max(r1, r2);
    if (r1 <= availW && r2 <= availW && maxW < bestMax) {
      bestMax = maxW;
      bestIdx = i;
    }
  }

  if (bestIdx > 0) {
    if (pills[bestIdx].previousElementSibling !== brk) {
      strip.insertBefore(brk, pills[bestIdx]);
    }
    brk.classList.remove('hidden');
  } else {
    brk.classList.add('hidden');
  }
}

function ensureOnboardResizeObserver(): void {
  if (onboardResizeObserver || typeof ResizeObserver === 'undefined') return;
  const strip = $('#onboardStrip') as HTMLElement | null;
  if (!strip) return;
  onboardResizeObserver = new ResizeObserver(() => {
    cancelAnimationFrame(onboardWrapRaf);
    onboardWrapRaf = requestAnimationFrame(() => syncOnboardWrapLayout(false));
  });
  onboardResizeObserver.observe(strip);
}

/** Folds the strip behind its label; only phones do (01-base-layout.css), everywhere else it stays open. */
function applyOnboardFold(): void {
  const open = uiSessionStore.get().onboardStripOpen;
  ($('.onboard-bar') as HTMLElement | null)?.classList.toggle('is-open', open);
  ($('#btnOnboardToggle') as HTMLElement | null)?.setAttribute('aria-expanded', String(open));
}

function renderOnboardToggle(on: number, total: number): void {
  const btn = $('#btnOnboardToggle') as HTMLButtonElement | null;
  const count = $('#onboardCount') as HTMLElement | null;
  if (!btn || !count) return;
  count.textContent = `${on}/${total}`;
  btn.onclick = () => {
    uiSessionStore.patch({ onboardStripOpen: !uiSessionStore.get().onboardStripOpen });
    applyOnboardFold();
  };
  applyOnboardFold();
}

export function renderOnboardBar(dipStates: DipSwitchState[]): void {
  const strip = $('#onboardStrip') as HTMLElement | null;
  if (!strip) return;
  const dipById: Record<number, DipSwitchState> = {};
  dipStates.forEach((d) => { dipById[d.id] = d; });

  const extClaims = getExternalPinClaims();
  const obDefs = getActiveOnboardDefs();
  const chips = obDefs.map((ob) => {
    const dipIds = getOnboardDipIds(ob);
    const dips = dipIds.map((id) => dipById[id]).filter((d): d is DipSwitchState => Boolean(d));
    const claimedPin = Array.isArray(ob.pins) ? ob.pins.find((p) => Boolean(extClaims[p.pinId])) : null;
    const extBlocked = Boolean(dips.some((d) => d.forcedOff) || (!dips.length && claimedPin));
    const isOn = dips.length ? (!extBlocked && dips.some((d) => d.on)) : (!extBlocked && Boolean(state.onboard[ob.id]));
    const obName = tOnboard(ob, 'name');
    const obShort = tOnboard(ob, 'shortName') || obName;
    const activeVariant = getActiveOnboardVariant(ob, state.onboardVariants);
    const tag = dipIds.length
      ? `S1-${dipIds.join(',')}`
      : (activeVariant
          ? (activeVariant.shortLabelKey ? t(activeVariant.shortLabelKey) : activeVariant.shortLabel)
          : (ob.pinInfo || '').split(' ')[0]);
    const blockReason = dips.find((d) => d.forcedOff)?.reason || (claimedPin ? extClaims[claimedPin.pinId].compName : '');
    const title = extBlocked
      ? (ob.isWirelessSlot ? t('onboard.wirelessBlocked') : t('onboard.disabledReason', { name: obName, reason: blockReason }))
      : (ob.isWirelessSlot
          ? t('onboard.wirelessTitle')
          : t('onboard.toggleTitle', { name: obName, pinInfo: ob.pinInfo || '', action: isOn ? t('onboard.actionDisable') : t('onboard.actionEnable') }));

    return `
      <div class="ob-pill ${isOn ? 'active' : ''} ${extBlocked ? 'ext-blocked' : ''}"
           style="--ob-accent:${ob.accent || '#38bdf8'}"
           data-ob-pill="${ob.id}">
        <button class="ob-pill-main" type="button" data-ob-toggle="${ob.id}" title="${escapeHtml(title)}">
          <span class="ob-dot"></span>
          <span>${escapeHtml(obShort)}</span>
          <span class="ob-dip-tag">${extBlocked ? 'EXT' : escapeHtml(tag)}</span>
        </button>
        <button class="ob-pill-info" type="button" data-ob-info="${ob.id}" title="${escapeHtml(t('catalog.infoTitle', { role: obName }))}" aria-label="${escapeHtml(t('catalog.infoTitle', { role: obName }))}">i</button>
      </div>`;
  });

  strip.innerHTML = chips.join('') + '<span class="ob-row-break hidden" aria-hidden="true"></span>';
  strip.querySelectorAll<HTMLElement>('[data-ob-pill]').forEach((pill) => {
    const obId = pill.dataset.obPill;
    if (!obId) return;
    pill.addEventListener('mouseenter', () => appBus.emit('hover:hw', { hwId: obId }));
    pill.addEventListener('mouseleave', () => appBus.emit('hover:hw', { hwId: null }));
  });
  strip.querySelectorAll<HTMLElement>('[data-ob-toggle]').forEach((btn) => {
    const obId = btn.dataset.obToggle;
    if (!obId) return;
    btn.addEventListener('click', () => toggleOnboardComponent(obId));
  });
  strip.querySelectorAll<HTMLElement>('[data-ob-info]').forEach((btn) => {
    const obId = btn.dataset.obInfo;
    if (!obId) return;
    btn.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      appBus.emit('modal:openComponentInfo', { compId: obId });
    });
  });
  renderOnboardToggle(strip.querySelectorAll('.ob-pill.active').length, chips.length);
  ensureOnboardResizeObserver();
  syncOnboardWrapLayout(true);
}

export function renderDipStrip(dipStates: DipSwitchState[]): void {
  const strip = $('#dipStrip') as HTMLElement | null;
  if (!strip) return;
  strip.innerHTML = dipStates.map((d) =>
    `<button class="dip-pill ${d.on ? 'on' : 'off'} ${d.lockedOn ? 'locked' : ''}" data-dip-btn="${d.id}" title="S1-${d.id} (${d.pin}): ${escapeHtml(d.reason)}">${d.id}:${d.on ? 'ON' : 'OFF'}</button>`
  ).join('');
  strip.querySelectorAll<HTMLElement>('[data-dip-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dipId = parseInt(btn.dataset.dipBtn || '', 10);
      if (Number.isFinite(dipId)) toggleDipSwitch(dipId);
    });
  });
}
