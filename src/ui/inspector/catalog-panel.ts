// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Left Component Catalog Panel (Topic/Bus Grouping, Filtering, Portrait Module Cards & Quick Locate)
import { resolveAssetUrl } from '../../core/constants';
import { escapeHtml } from '../../core/html';
import { state } from '../../core/state';
import { $, bindHwHover } from '../dom-utils';
import { isMobileShell } from '../layout/viewport';
import { selectOnCanvas } from '../workbench/canvas-selection';
import { placementInputFor } from '../workbench/placement/input';
import {
  canAddComponent, computeDipStates, countActiveByCompId, getDisplayLabel, getEffectiveMaxPerDesign, getExternalPinClaims
} from '../../core/hardware';
import { boardSupportsExternalModules, getActiveBoard, getActiveOnboardDefs, getOnboardDipIds } from '../../boards';
import { CATALOG, getModuleGuide } from '../../catalog';
import { getLocale, t, tComp, tCategory, tOnboard } from '../../i18n/index';
import { appBus } from '../../store/bus';
import { canvasSelection } from '../../store/canvas-selection';
import { settingsStore } from '../../store/settings';
import { toggleOnboardComponent } from '../../store/project';
import type { ComponentDef } from '../../types';

const ONBOARD_CATEGORY = 'Onboard';
const PREFERRED_TOPIC_ORDER = ['Environment', 'Medical & Bio', 'Light & Distance', 'Motion & Motors', 'Input & Display', 'Wireless & Comms'];
const PREFERRED_BUS_ORDER = ['I2C Sensors', 'I2C Actuators & Input', 'UART Modules', 'PWM & Motion', 'Analog Sensors', 'Digital & 1-Wire'];

type CatalogGroupMode = 'topic' | 'bus';

let searchText = '';
let groupMode: CatalogGroupMode = 'topic';
/** `All`, `Onboard`, or a topic or bus of the modules. */
let category = 'All';

export function searchCatalog(text: string): void {
  searchText = text;
  renderCatalogList();
}

export function showCatalogCategory(next: string): void {
  category = next;
  renderCategoryTabs();
  renderCatalogList();
}

export function groupCatalogBy(mode: CatalogGroupMode): void {
  groupMode = mode;
  showCatalogCategory('All');
}

export function hasBoardOnboardEquivalent(comp: ComponentDef): boolean {
  if (!comp.onboardEquivalent) return false;
  return getActiveOnboardDefs().some((ob) => ob.id === comp.onboardEquivalent);
}

export function renderCategoryTabs(): void {
  const field = groupMode === 'topic' ? 'topic' : 'category';
  const order = field === 'topic' ? PREFERRED_TOPIC_ORDER : PREFERRED_BUS_ORDER;
  const supportsExternal = boardSupportsExternalModules(getActiveBoard());
  const components = supportsExternal ? CATALOG.components : [];
  const rawCats = [...new Set(components.map((c) => c[field]).filter((v): v is string => Boolean(v)))].sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    const ra = ia === -1 ? order.length : ia;
    const rb = ib === -1 ? order.length : ib;
    return ra !== rb ? ra - rb : a.localeCompare(b);
  });
  const hasOnboard = getActiveOnboardDefs().length > 0;
  const cats = !supportsExternal && hasOnboard
    ? [ONBOARD_CATEGORY]
    : (hasOnboard ? ['All', ONBOARD_CATEGORY, ...rawCats] : ['All', ...rawCats]);
  if (!cats.includes(category)) category = cats[0];

  document.querySelectorAll<HTMLElement>('.grp-mode-btn').forEach((b) => {
    const isActive = b.dataset.groupMode === groupMode;
    b.classList.toggle('active', isActive);
    b.setAttribute('aria-selected', String(isActive));
  });

  const container = $('#categoryTabs') as HTMLElement | null;
  if (!container) return;
  container.innerHTML = cats.map((c) => {
    const label = c === ONBOARD_CATEGORY ? t('catalog.catOnboard') : tCategory(c);
    return `<button class="cat-btn ${category === c ? 'active' : ''}" data-cat="${escapeHtml(c)}">${escapeHtml(label)}</button>`;
  }).join('');
  container.querySelectorAll<HTMLElement>('.cat-btn').forEach((btn) => {
    btn.addEventListener('click', () => showCatalogCategory(btn.dataset.cat || 'All'));
  });
}

export function badgeClass(iface: string): string {
  if (iface.includes('I2C')) return 'badge-i2c';
  if (iface.includes('UART') || iface.includes('SLOT')) return 'badge-uart';
  if (iface.includes('PWM')) return 'badge-pwm';
  if (iface.includes('ANALOG')) return 'badge-analog';
  if (iface.includes('DRIVER')) return 'badge-warn';
  return '';
}

export function shortInterfaceLabel(iface: string): string {
  if (iface === 'ONBOARD SLOT') return t('iface.slot');
  if (iface === 'DRIVER ONLY') return t('iface.driver');
  if (iface === 'INTERRUPT') return 'INT';
  if (iface === 'ANALOG / DIG') return 'ANALOG';
  if (iface === 'PWM / DIG') return 'PWM';
  return iface;
}

function renderOnboardCatalogItemsHtml(query: string): string {
  const board = getActiveBoard();
  const obDefs = getActiveOnboardDefs();
  if (!obDefs.length) return '';

  const dipStates = computeDipStates();
  const dipById: Record<number, (typeof dipStates)[number]> = {};
  dipStates.forEach((d) => { dipById[d.id] = d; });
  const extClaims = getExternalPinClaims();

  interface ObCardEntry {
    id: string;
    name: string;
    pinInfo: string;
    tag: string;
    accent: string;
    isOn: boolean;
    extBlocked: boolean;
    title: string;
    searchBlob: string;
  }

  const entries: ObCardEntry[] = obDefs.map((ob) => {
    const dipIds = getOnboardDipIds(ob);
    const dips = dipIds.map((id) => dipById[id]).filter((d): d is (typeof dipStates)[number] => Boolean(d));
    const claimedPin = Array.isArray(ob.pins) ? ob.pins.find((p) => Boolean(extClaims[p.pinId])) : null;
    const extBlocked = Boolean(dips.some((d) => d.forcedOff) || (!dips.length && claimedPin));
    const isOn = dips.length ? (!extBlocked && dips.some((d) => d.on)) : (!extBlocked && Boolean(state.onboard[ob.id]));
    const obName = tOnboard(ob, 'name');
    const obShort = tOnboard(ob, 'shortName') || obName;
    const tag = dipIds.length ? `S1-${dipIds.join(',')}` : (ob.pinInfo || '').split(' ')[0];
    const blockReason = dips.find((d) => d.forcedOff)?.reason || (claimedPin ? extClaims[claimedPin.pinId].compName : '');
    const title = extBlocked
      ? (ob.isWirelessSlot ? t('onboard.wirelessBlocked') : t('onboard.disabledReason', { name: obName, reason: blockReason }))
      : (ob.isWirelessSlot
          ? t('onboard.wirelessTitle')
          : t('onboard.toggleTitle', {
              name: obName,
              pinInfo: ob.pinInfo || '',
              action: isOn ? t('onboard.actionDisable') : t('onboard.actionEnable')
            }));
    return {
      id: ob.id,
      name: obName,
      pinInfo: ob.pinInfo || board.shortName,
      tag: extBlocked ? 'EXT' : tag,
      accent: ob.accent || '#38bdf8',
      isOn,
      extBlocked,
      title,
      searchBlob: `onboard ${ob.id} ${ob.name} ${obName} ${obShort} ${ob.pinInfo || ''} ${tag} ${ob.info?.summary || ''}`.toLowerCase()
    };
  });

  const filtered = query ? entries.filter((e) => e.searchBlob.includes(query)) : entries;
  return filtered.map((e) => {
    const btnText = e.extBlocked ? '✕' : (e.isOn ? '✓' : '+');
    return `
      <div class="cat-item cat-item-onboard ${e.isOn ? 'added' : ''} ${e.extBlocked ? 'maxed' : ''}"
           style="--ob-accent:${escapeHtml(e.accent)}"
           data-ob-card="${escapeHtml(e.id)}"
           title="${escapeHtml(e.title)}">
        <div class="cat-card-top">
          <div class="cat-badges-inline">
            <span class="badge badge-onboard">${escapeHtml(t('onboard.label'))}</span>
            ${e.tag ? `<span class="badge">${escapeHtml(e.tag)}</span>` : ''}
          </div>
          <div class="cat-card-actions">
            <button class="cat-info-btn" type="button" data-info="${escapeHtml(e.id)}" title="${escapeHtml(t('catalog.infoTitle', { role: e.name }))}" aria-label="${escapeHtml(t('catalog.infoTitle', { role: e.name }))}">i</button>
            <button class="cat-add-btn" type="button" ${e.extBlocked ? 'disabled' : ''} aria-label="${escapeHtml(e.title)}">${btnText}</button>
          </div>
        </div>
        <div class="cat-ob-body">
          <span class="ob-dot" aria-hidden="true"></span>
          <div class="cat-ob-meta">
            <div class="cat-role">${escapeHtml(e.name)}</div>
            <div class="cat-model">${escapeHtml(e.pinInfo)}</div>
          </div>
        </div>
      </div>`;
  }).join('');
}

export function renderCatalogList(): void {
  const q = searchText.trim().toLowerCase();
  const field = groupMode === 'topic' ? 'topic' : 'category';
  const showOnboard = category === ONBOARD_CATEGORY || (category === 'All' && q.length > 0);
  const onboardHtml = showOnboard ? renderOnboardCatalogItemsHtml(q) : '';

  const isBeginner = settingsStore.getBasePreset() === 'beginner';
  const supportsExternal = boardSupportsExternalModules(getActiveBoard());
  const components = supportsExternal ? CATALOG.components : [];
  const list = category === ONBOARD_CATEGORY
    ? []
    : components.filter((c) => {
        // On boards that already integrate this peripheral onboard (e.g. K-Comp V2), hide external duplicates in Beginner mode
        if (isBeginner && hasBoardOnboardEquivalent(c) && countActiveByCompId(c.id) === 0) return false;
        if (category !== 'All' && c[field] !== category) return false;
        if (!q) return true;
        const guideSummary = getModuleGuide(c.id, getLocale())?.summary || '';
        const locSub = tComp(c, 'subtitle');
        const locName = getDisplayLabel(c);
        return `${locName} ${locSub} ${c.friendlyName || ''} ${c.name} ${c.subtitle || ''} ${c.topic || ''} ${c.interface} ${c.i2cAddr || ''} ${guideSummary}`.toLowerCase().includes(q);
      });

  const container = $('#catalogList') as HTMLElement | null;
  if (!container) return;
  const externalHtml = list.map((c) => {
    const cnt = countActiveByCompId(c.id);
    const eff = getEffectiveMaxPerDesign(c.id);
    const max = eff.max;
    const maxed = !canAddComponent(c.id);
    const btnText = maxed ? (max === 1 ? '✓' : `${cnt}/${max}`) : (cnt ? `${cnt}/${max}` : '+');
    const roleTitle = getDisplayLabel(c);
    const limitReason = eff.limitedByDriver && eff.packId && eff.driverMax !== null
      ? t('toast.driverLimitReason', {
          pack: eff.packId,
          max: eff.driverMax,
          mode: eff.multiInstanceMode || 'singleton'
        })
      : (tComp(c, 'maxReason') || t('catalog.limitReached'));
    const limitTitle = maxed
      ? t('catalog.maxTitle', { max, reason: limitReason })
      : t('catalog.addTitle', { role: roleTitle, model: c.name });
    const secondBadge = c.protoArea
      ? `<span class="badge badge-proto" title="${escapeHtml(tComp(c, 'protoNote') || t('catalog.protoFallback'))}">PROTO</span>`
      : (c.i2cAddr
          ? `<span class="badge">${c.i2cAddr}</span>`
          : ((c.voltage || '').includes('ONLY') ? `<span class="badge badge-warn">3.3V!</span>` : ''));

    const alsoOnboardBadge = hasBoardOnboardEquivalent(c)
      ? `<span class="badge badge-also-onboard" title="${escapeHtml(t('catalog.alsoOnboardTitle'))}">${escapeHtml(t('catalog.alsoOnboard'))}</span>`
      : '';

    const activeCountChip = cnt
      ? `<span class="cat-active-qty" title="${escapeHtml(t('catalog.placedCount', { count: cnt }))}">×${cnt}</span>`
      : '';
    const locateBtn = cnt
      ? `<button class="cat-locate-btn" type="button" data-cat-locate="${c.id}" title="${escapeHtml(t('catalog.locateTitle', { role: roleTitle }))}" aria-label="${escapeHtml(t('catalog.locateTitle', { role: roleTitle }))}">⌖</button>`
      : '';

    return `
      <div class="cat-item ${cnt ? 'added' : ''} ${maxed ? 'maxed' : ''} ${document.body.dataset.placingId === c.id ? 'is-placing' : ''}" data-add="${c.id}" tabindex="0" title="${escapeHtml(limitTitle)}">
        <div class="cat-card-top">
          <div class="cat-badges-inline">
            <span class="badge ${badgeClass(c.interface)}">${shortInterfaceLabel(c.interface)}</span>
            ${secondBadge}
            ${alsoOnboardBadge}
          </div>
          <div class="cat-card-actions">
            ${locateBtn}
            <button class="cat-info-btn" type="button" data-info="${c.id}" title="${escapeHtml(t('catalog.infoTitle', { role: roleTitle }))}" aria-label="${escapeHtml(t('catalog.infoTitle', { role: roleTitle }))}">i</button>
            <button class="cat-add-btn" type="button" aria-label="${escapeHtml(t('catalog.addAria', { role: roleTitle }))}">${btnText}</button>
          </div>
        </div>
        <div class="cat-thumb-stage">
          <img class="cat-thumb" src="${resolveAssetUrl(c.svgFile)}" alt="${escapeHtml(roleTitle)}" loading="lazy" />
        </div>
        <div class="cat-meta">
          <div class="cat-role">${escapeHtml(roleTitle)}${activeCountChip}</div>
          <div class="cat-model">${escapeHtml(c.name)}</div>
        </div>
      </div>`;
  }).join('');
  const onboardOnlyBanner = !supportsExternal
    ? `<div class="empty-state" data-onboard-only>${escapeHtml(t('catalog.onboardOnlyHint'))}</div>`
    : '';
  container.innerHTML = onboardOnlyBanner + onboardHtml + externalHtml;

  container.querySelectorAll<HTMLElement>('.cat-locate-btn').forEach((btn) => {
    btn.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      const cid = btn.dataset.catLocate;
      if (!cid) return;
      const matches = state.active.filter((i) => i.compId === cid);
      if (!matches.length) return;
      const curIdx = matches.findIndex((i) => i.instanceId === canvasSelection.moduleId());
      const next = matches[(curIdx + 1) % matches.length];
      appBus.emit('ui:showBoard');
      selectOnCanvas({ kind: 'module', instanceId: next.instanceId });
      appBus.emit('target:flash', { instanceId: next.instanceId, panIfOffscreen: true });
    });
  });

  container.querySelectorAll<HTMLElement>('.cat-info-btn').forEach((btn) => {
    btn.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      const cid = btn.dataset.info;
      if (cid) appBus.emit('modal:openComponentInfo', { compId: cid });
    });
  });

  container.querySelectorAll<HTMLElement>('.cat-item[data-ob-card]').forEach((item) => {
    const obId = item.dataset.obCard;
    if (!obId) return;
    item.addEventListener('click', (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('.cat-info-btn')) return;
      toggleOnboardComponent(obId);
      appBus.emit('target:flash', { onboardId: obId });
    });
    bindHwHover(item, obId);
  });

  container.querySelectorAll<HTMLElement>('.cat-item[data-add]').forEach((item) => {
    const cid = item.dataset.add;
    if (!cid) return;
    item.addEventListener('click', (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('.cat-info-btn') || target?.closest('.cat-locate-btn')) return;
      // Click-to-place (#70/#72): the ghost follows the mouse, or starts at the suggested slot on touch (mobile: in
      // the board view); Shift+click adds immediately.
      appBus.emit('placement:request', { id: cid, quick: e.shiftKey, input: placementInputFor(e), mobile: isMobileShell() });
    });
    // Keyboard (#72): Enter / Space on the focused item start the ghost at its slot, again places it.
    item.addEventListener('keydown', (e: KeyboardEvent) => {
      if ((e.key !== 'Enter' && e.key !== ' ') || e.target !== item || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      e.stopPropagation();
      appBus.emit('placement:request', {
        id: cid, quick: e.shiftKey, repeatConfirms: true, input: 'keyboard', mobile: isMobileShell()
      });
    });
    if (item.classList.contains('added')) bindHwHover(item, cid);
  });
}
