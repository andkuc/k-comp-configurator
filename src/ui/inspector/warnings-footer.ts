// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Footer Resource Gauges (SRAM / 5V USB Current), Clickable Warnings Bar & Canvas Tooltips
import { escapeHtml } from '../../core/html';
import { state, formatRamAmount } from '../../core/state';
import { $ } from '../dom-utils';
import { openSheet } from '../layout/sheet';
import { computeCurrentBudget } from '../../core/hardware';
import { t } from '../../i18n/index';
import { getActiveBoard, getActiveOnboardVariant } from '../../boards';
import { appBus } from '../../store/bus';
import { uiSessionStore } from '../../store/ui-session';
import { reassignComponentPin, toggleOnboardComponent } from '../../store/project';
import type { SramBreakdown, SupplyStatus, UsbCurrentEstimate, WarningItem, WarningQuickAction } from '../../types';
import { offersSupply } from '../circuit-scope';

export function renderSram(sramInfo: SramBreakdown | number | null | undefined): void {
  const isObj = typeof sramInfo === 'object' && sramInfo !== null;
  const used = isObj ? sramInfo.used : Number(sramInfo || 0);
  const total = isObj ? sramInfo.total : getActiveBoard().electrical.sramBytes;
  const breakdown = isObj && Array.isArray(sramInfo.breakdown) ? sramInfo.breakdown : [];
  const pct = Math.min(100, Math.round((used / total) * 100));
  const pill = $('#sramText') as HTMLElement | null;
  if (pill) {
    const lvl = pct >= 85 ? 'danger' : pct >= 70 ? 'warn' : 'ok';
    pill.innerHTML = `<span class="gauge-lbl">SRAM ${pct}%</span><span class="gauge-track"><span class="gauge-fill is-${lvl}" style="width:${pct}%"></span></span>`;
    const fmt = formatRamAmount(used, total);
    const head = total >= 16384
      ? `RAM: ${fmt.usedStr} / ${fmt.totalStr} (${pct}%)`
      : t('bottom.sramTitle', { used, total });
    pill.title = breakdown.length ? `${head}\n${breakdown.join('\n')}` : head;
    pill.className = 'sram-pill has-gauge' + (lvl !== 'ok' ? ' ' + lvl : '');
  }

  const oledBtn = $('#btnOledMode') as HTMLElement | null;
  if (oledBtn) {
    const modeOb = getActiveBoard().onboardPeripherals.find((o) => o.modeVariants?.length && state.onboard[o.id]);
    oledBtn.classList.toggle('hidden', !modeOb);
    if (modeOb) {
      const activeVar = getActiveOnboardVariant(modeOb, state.onboardVariants);
      const isLowMem = Boolean(activeVar?.isLowMemory);
      const suggest = !isLowMem && pct >= 70 && Boolean(modeOb.modeVariants?.some((v) => v.isLowMemory));
      const baseLbl = activeVar?.labelKey ? t(activeVar.labelKey) : (activeVar?.label || '');
      oledBtn.textContent = suggest ? t('bottom.oledSuggest') : baseLbl;
      oledBtn.className = 'btn-oled-mode' + (isLowMem ? ' is-paged' : (suggest ? ' suggest-paged' : ''));
      oledBtn.title = activeVar?.titleKey ? t(activeVar.titleKey) : baseLbl;
    }
  }
}

/** Current against the limit of whatever feeds the board: USB, or the battery or adapter at one of its inputs. */
export function renderCurrent(cur: UsbCurrentEstimate, supplies: ReadonlyArray<SupplyStatus> = []): void {
  const pill = $('#currentText') as HTMLElement | null;
  if (!pill) return;
  const { total, max, ref } = computeCurrentBudget(supplies);
  const pct = Math.min(100, Math.round((total / max) * 100));
  const lvl = total >= max * 0.9 ? 'danger' : total >= max * 0.7 ? 'warn' : 'ok';
  pill.innerHTML = `<span class="gauge-lbl">${escapeHtml(ref ?? '5V')} ~${total}mA</span><span class="gauge-track"><span class="gauge-fill is-${lvl}" style="width:${pct}%"></span></span>`;
  const head = ref ? t('bottom.currentTitleSource', { ref, total, max }) : t('bottom.currentTitle', { total, max });
  pill.title = `${head}\n${cur.breakdown.join('\n')}`;
  pill.className = 'sram-pill current-pill has-gauge' + (lvl !== 'ok' ? ' ' + lvl : '');
}

const warningIcon = (w: WarningItem): string => (w.actionNeeded ? '⚡' : w.advisory ? 'ℹ' : '⚠');

function quickActionHtml(qa: WarningQuickAction): string {
  if (qa.pinReassign) {
    return `<button class="warn-quick-btn" type="button" data-quick-inst="${escapeHtml(qa.pinReassign.instanceId)}" data-quick-cpin="${escapeHtml(qa.pinReassign.compPinId)}" data-quick-npin="${escapeHtml(qa.pinReassign.newPinId)}">${escapeHtml(qa.label)}</button>`;
  }
  if (qa.ownSupply) {
    // Batteries are offered from Intermediate on, or when the project already has one.
    return offersSupply(state.circuit)
      ? `<button class="warn-quick-btn" type="button" data-quick-supply="${escapeHtml(qa.ownSupply.instanceId)}">${escapeHtml(qa.label)}</button>`
      : '';
  }
  return `<button class="warn-quick-btn" type="button" data-quick-free="${escapeHtml(qa.onboardId || '')}">${escapeHtml(t('warn.disableBtn', { label: qa.label }))}</button>`;
}

/** One row per warning. In the sheet "locate" is a button, so it can be reached without a mouse. */
function warningsHtml(warns: WarningItem[], inSheet = false): string {
  return warns.map((w, idx) => {
    const quickHtml = (w.quickActions ?? []).map(quickActionHtml).join('');
    const hasTarget = !!w.target;
    const locateHint = hasTarget ? ` title="${escapeHtml(t('warn.clickToLocate'))}"` : '';
    const jumpIcon = !hasTarget ? '' : inSheet
      ? `<button class="warn-locate-btn" type="button" aria-label="${escapeHtml(t('warn.clickToLocate'))}">⌖</button>`
      : `<span class="warn-locate-ico" aria-hidden="true">⌖</span>`;
    const cls = `warn-item${w.actionNeeded ? ' action-needed' : ''}${w.advisory ? ' is-advisory' : ''}${hasTarget ? ' is-clickable' : ''}`;
    return `<div class="${cls}" data-warn-idx="${idx}"${locateHint}><span>${warningIcon(w)}</span><span class="warn-text">${escapeHtml(w.text)}</span>${quickHtml}${jumpIcon}</div>`;
  }).join('');
}

/** Quick actions and "locate" of the rows in `root`; `before` runs ahead of each of them (the sheet closes itself). */
function bindWarningActions(root: HTMLElement, warns: WarningItem[], before: () => void = () => {}): void {
  root.querySelectorAll<HTMLElement>('[data-quick-free]').forEach((btn) => {
    btn.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      const obId = btn.dataset.quickFree;
      before();
      if (obId) toggleOnboardComponent(obId);
    });
  });

  root.querySelectorAll<HTMLElement>('[data-quick-npin]').forEach((btn) => {
    btn.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      const inst = btn.dataset.quickInst;
      const cpin = btn.dataset.quickCpin;
      const npin = btn.dataset.quickNpin;
      before();
      if (inst && cpin && npin) reassignComponentPin(inst, cpin, npin);
    });
  });

  root.querySelectorAll<HTMLElement>('[data-quick-supply]').forEach((btn) => {
    btn.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      const inst = btn.dataset.quickSupply;
      before();
      if (inst) appBus.emit('supply:own', { instanceId: inst });
    });
  });

  root.querySelectorAll<HTMLElement>('.warn-item.is-clickable').forEach((row) => {
    row.addEventListener('click', (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('.warn-quick-btn')) return;
      const idx = parseInt(row.dataset.warnIdx || '-1', 10);
      const w = warns[idx];
      if (!w || !w.target) return;
      before();
      if (w.target.instanceId) {
        state.focusedId = w.target.instanceId;
        uiSessionStore.patch({ focusedId: w.target.instanceId });
        appBus.emit('workspace:recompute');
      }
      appBus.emit('target:flash', w.target);
    });
  });
}

/** The list behind the counter chip, as a sheet; it closes before an action so the board is in view for the result. */
function openWarningsSheet(chip: HTMLElement, warns: WarningItem[]): void {
  const sheet = openSheet({
    title: t('warn.count', { count: warns.length }),
    closeLabel: t('modal.close'),
    html: warningsHtml(warns, true),
    trigger: chip,
    onClose: () => chip.setAttribute('aria-expanded', 'false')
  });
  chip.setAttribute('aria-expanded', 'true');
  bindWarningActions(sheet.body, warns, () => sheet.close());
}

/** Bar above the canvas and, for phones, the counter chip next to the onboard strip; CSS shows one of the two (#92). */
export function renderWarnings(warns: WarningItem[]): void {
  const bar = $('#warningsBar') as HTMLElement | null;
  const chip = $('#btnWarnings') as HTMLElement | null;
  const advisoryOnly = warns.length > 0 && warns.every((w) => !!w.advisory);
  for (const el of [bar, chip]) {
    el?.classList.toggle('hidden', !warns.length);
    el?.classList.toggle('is-advisory-only', advisoryOnly);
  }
  if (!warns.length) return;
  if (bar) {
    bar.innerHTML = warningsHtml(warns);
    bindWarningActions(bar, warns);
  }
  if (chip) {
    const lead = warns.find((w) => w.actionNeeded) ?? warns.find((w) => !w.advisory) ?? warns[0];
    chip.innerHTML = `<span aria-hidden="true">${warningIcon(lead)}</span><span>${warns.length}</span>`;
    chip.setAttribute('aria-label', t('warn.count', { count: warns.length }));
    chip.onclick = () => openWarningsSheet(chip, warns);
  }
}

/** Room for the fingertip between the touched point and the pinned info, and to the canvas edge (px). */
const PIN_GAP_PX = 26;
const PIN_MARGIN_PX = 8;

export function showCustomTooltip(html: string, ev?: unknown): void {
  const tip = $('#boardTooltip') as HTMLElement | null;
  if (!tip) return;
  tip.innerHTML = html;
  tip.classList.remove('hidden', 'is-pinned');
  moveTooltip(ev);
}

/** Info pinned by a tap (#95): above the finger, below it where there is no room, always inside the canvas. */
export function pinTooltip(html: string, at: { clientX: number; clientY: number }): void {
  const wrapEl = $('#canvasWrapper') as HTMLElement | null;
  const tip = $('#boardTooltip') as HTMLElement | null;
  if (!wrapEl || !tip) return;
  tip.innerHTML = html;
  tip.classList.remove('hidden');
  tip.classList.add('is-pinned');
  // At the left edge the box gets its full width, so it is measured there.
  tip.style.left = '0px';
  tip.style.top = '0px';
  const wrap = wrapEl.getBoundingClientRect();
  const box = tip.getBoundingClientRect();
  const x = at.clientX - wrap.left;
  const y = at.clientY - wrap.top;
  const above = y - box.height - PIN_GAP_PX;
  const top = above >= PIN_MARGIN_PX ? above : y + PIN_GAP_PX;
  tip.style.left = `${Math.max(PIN_MARGIN_PX, Math.min(wrap.width - box.width - PIN_MARGIN_PX, x - box.width / 2))}px`;
  tip.style.top = `${Math.max(PIN_MARGIN_PX, Math.min(wrap.height - box.height - PIN_MARGIN_PX, top))}px`;
}

export function moveTooltip(ev: unknown): void {
  const wrapEl = $('#canvasWrapper') as HTMLElement | null;
  const tip = $('#boardTooltip') as HTMLElement | null;
  if (!wrapEl || !tip || !ev || typeof ev !== 'object') return;
  const coords = ev as { clientX?: number; clientY?: number };
  if (typeof coords.clientX !== 'number' || typeof coords.clientY !== 'number') return;
  const wrap = wrapEl.getBoundingClientRect();
  tip.style.left = `${Math.min(wrap.width - 235, Math.max(8, coords.clientX - wrap.left + 14))}px`;
  tip.style.top = `${Math.min(wrap.height - 85, Math.max(8, coords.clientY - wrap.top + 14))}px`;
}

export function hideTooltip(): void {
  const tip = $('#boardTooltip') as HTMLElement | null;
  tip?.classList.add('hidden');
  tip?.classList.remove('is-pinned');
}
