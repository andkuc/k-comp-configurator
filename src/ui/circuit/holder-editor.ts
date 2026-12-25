// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Measuring card of a battery holder (#165): a drawing with letters and one field per letter; the drawing follows while typing
//
// A dialog of its own, because the inspector and the Shield panel draw themselves again after every change. Its fields are
// built once and only their texts change, so the focus stays where it is.
import { formatNumber } from '../../core/hardware';
import { escapeHtml } from '../../core/html';
import { cellPackLabel } from '../../core/power';
import {
  formatHolderPoints,
  HOLDER_KEYS,
  HOLDER_RANGES,
  MAX_HOLDER_HOLES,
  parseHolderPoints,
  readHolderEntries,
  resolveBatteryHolder,
  type HolderKey,
  type HolderMeasure
} from '../../core/shield/battery-holder';
import { t } from '../../i18n/index';
import { settingsStore } from '../../store/settings';
import type { BatteryHolder, CircuitPartInstance, HolderPointMm, HolderValue } from '../../types';
import { closeDialog, openDialog } from '../layout/dialog';
import { renderHolderDrawing } from './holder-drawing';
import { formatMm, HOLDER_LETTERS, holderProblems, measureName, missingText, sourceName, type HolderMeasureId } from '../../core/shield/holder-text';

export type HolderPatch = Record<string, number | string>;

interface MeasureRow {
  readonly key: HolderMeasure;
  readonly id?: HolderMeasureId;
  readonly name: () => string;
  readonly value: (h: BatteryHolder) => HolderValue | null;
  readonly isShown: (h: BatteryHolder) => boolean;
}

const always = (): boolean => true;
const byLetter = (key: HolderMeasure, id: HolderMeasureId, value: MeasureRow['value'], isShown: MeasureRow['isShown'] = always): MeasureRow => ({
  key, id, name: () => t(`holder.${id}`), value, isShown
});
const isPlaced = (h: BatteryHolder): boolean => Boolean(h.holes && h.holes.pattern !== 'free');

const OUTLINE_ROWS: ReadonlyArray<MeasureRow> = [
  byLetter('holderLengthMm', 'length', (h) => h.length),
  byLetter('holderWidthMm', 'width', (h) => h.width),
  byLetter('holderHeightMm', 'height', (h) => h.height)
];
const HOLE_ROWS: ReadonlyArray<MeasureRow> = [
  byLetter('holderHoleDistMm', 'distance', (h) => h.holes?.distance ?? null, isPlaced),
  byLetter('holderHoleAcrossMm', 'across', (h) => h.holes?.across ?? null, (h) => h.holes?.pattern === 'rect'),
  byLetter('holderHoleMm', 'diameter', (h) => h.holes?.diameter ?? null, (h) => h.holes !== null),
  byLetter('holderHoleEdgeMm', 'edge', (h) => h.holes?.edge ?? null, isPlaced),
  { key: 'holderCountersinkMm', name: () => t('holder.countersink'), value: (h) => h.holes?.countersink ?? null, isShown: (h) => h.holes !== null }
];
const PIN_ROWS: ReadonlyArray<MeasureRow> = [
  { key: 'holderPinDrillMm', name: () => t('holder.pinDrill'), value: (h) => h.pins?.drill ?? null, isShown: always }
];
const ROWS = [...OUTLINE_ROWS, ...HOLE_ROWS, ...PIN_ROWS];

/** Nothing replaces these: without them no hole and no pin can be placed. */
const REQUIRED: ReadonlySet<HolderMeasure> = new Set(['holderHoleDistMm', 'holderHoleAcrossMm', 'holderHoleMm', 'holderPinDrillMm']);

type Choice = readonly [value: string, label: string];
interface ChoiceRow {
  readonly key: HolderKey;
  readonly name: () => string;
  readonly choices: (h: BatteryHolder, showExpert: boolean) => ReadonlyArray<Choice>;
  readonly value: (h: BatteryHolder, params: CircuitPartInstance['params']) => string;
  readonly isShown: (h: BatteryHolder) => boolean;
}
const PATTERN: ChoiceRow = {
  key: 'holderHoles',
  name: () => t('holder.pattern'),
  choices: (h, showExpert) => [
    ['none', t('holder.holesNone')],
    ['row', t('holder.holesRow')],
    ['cross', t('holder.holesCross')],
    ['rect', t('holder.holesRect')],
    ...(showExpert || h.holes?.pattern === 'free' || h.preset?.holes?.pattern === 'free' ? [['free', t('holder.holesFree')] as const] : [])
  ],
  value: (h) => h.holes?.pattern ?? 'none',
  isShown: always
};
const SPAN: ChoiceRow = {
  key: 'holderHoleSpan',
  name: () => t('holder.span'),
  choices: () => [['center', t('holder.spanCenter')], ['inner', t('holder.spanInner')]],
  value: (_h, params) => (readHolderEntries(params).holderHoleSpan ?? 'center'),
  isShown: isPlaced
};
const CONNECTION: ChoiceRow = {
  key: 'holderConnection',
  name: () => t('holder.kind'),
  choices: (h, showExpert) => [
    ['wires', t('holder.connWires')],
    ['studs', t('holder.connStuds')],
    ['plug', t('holder.connPlug')],
    ...(showExpert || h.connection === 'pins' || h.preset?.pins ? [['pins', t('holder.pins')] as const] : [])
  ],
  value: (h) => h.connection,
  isShown: (h) => h.mount !== 'soldered'
};
const EXIT: ChoiceRow = {
  key: 'holderExit',
  name: () => t('holder.exit'),
  choices: () => [['left', t('holder.exitLeft')], ['right', t('holder.exitRight')], ['top', t('holder.exitTop')], ['bottom', t('holder.exitBottom')]],
  value: (h) => h.exit,
  isShown: (h) => h.connection !== 'pins'
};
const CHOICES = [PATTERN, SPAN, CONNECTION, EXIT];

interface PointsBlock {
  readonly key: 'holderHolePoints' | 'holderPinPoints';
  readonly max: number;
  readonly name: (i: number) => string;
  readonly sheet: (h: BatteryHolder) => ReadonlyArray<HolderPointMm>;
  readonly isShown: (h: BatteryHolder) => boolean;
}
const HOLE_POINTS: PointsBlock = {
  key: 'holderHolePoints',
  max: MAX_HOLDER_HOLES,
  name: (i) => t('holder.hole', { n: i + 1 }),
  sheet: (h) => h.preset?.holes?.points ?? [],
  isShown: (h) => h.holes?.pattern === 'free'
};
const PIN_POINTS: PointsBlock = {
  key: 'holderPinPoints',
  max: 2,
  name: (i) => (i === 0 ? '+' : '−'),
  sheet: (h) => (h.preset?.pins ? [h.preset.pins.plus, h.preset.pins.minus] : []),
  isShown: (h) => h.connection === 'pins'
};
const POINTS = [HOLE_POINTS, PIN_POINTS];

/** Everything that was measured or chosen in the card; mounting, holder and arrangement belong to the inspector. */
const CARD_KEYS = HOLDER_KEYS.filter((k) => k !== 'holderMount' && k !== 'holderPreset' && k !== 'holderLayout');

const numberInput = (attrs: string, label: string): string =>
  `<input type="number" inputmode="decimal" step="0.1" class="circuit-input" ${attrs} aria-label="${escapeHtml(label)}"/>`;

function measureRowHtml(row: MeasureRow): string {
  const [min, max] = HOLDER_RANGES[row.key];
  const name = row.name();
  return `
    <div class="holder-row" data-holder-row="${row.key}">
      <span class="holder-letter" aria-hidden="true">${row.id ? HOLDER_LETTERS[row.id] : ''}</span>
      <span class="holder-name">${escapeHtml(name)}</span>
      ${numberInput(`min="${min}" max="${max}" data-holder-mm="${row.key}"`, `${row.id ? measureName(row.id) : name} (mm)`)}
      <span class="holder-src" data-holder-src="${row.key}"></span>
    </div>`;
}

const choiceRowHtml = (row: ChoiceRow, h: BatteryHolder, showExpert: boolean): string => `
    <label class="holder-row is-choice" data-holder-row="${row.key}">
      <span class="holder-name">${escapeHtml(row.name())}</span>
      <select class="circuit-select" data-holder-choice="${row.key}">
        ${row.choices(h, showExpert).map(([value, name]) => `<option value="${value}">${escapeHtml(name)}</option>`).join('')}
      </select>
    </label>`;

function pointsHtml(block: PointsBlock): string {
  const rows = Array.from({ length: block.max }, (_, i) => {
    const name = block.name(i);
    const field = (axis: 'x' | 'y'): string => numberInput(`min="0" max="300" data-holder-point="${block.key}" data-i="${i}" data-axis="${axis}"`, `${name} ${axis} (mm)`);
    return `<div class="holder-point" data-holder-point-row="${block.key}:${i}"><span>${escapeHtml(name)}</span><span aria-hidden="true">x</span>${field('x')}<span aria-hidden="true">y</span>${field('y')}</div>`;
  });
  return `<div class="holder-points" data-holder-row="${block.key}"><p>${escapeHtml(t('holder.fromCorner'))}</p>${rows.join('')}</div>`;
}

function sheetHtml(h: BatteryHolder): string {
  if (!h.preset) return '';
  const { maker, model, source } = h.preset;
  const text = escapeHtml(t('holder.sheet', { name: `${maker} ${model}`, date: source.readOn }));
  return `<p class="holder-sheet">${source.url ? `<a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">${text}</a>` : text}</p>`;
}

function cardHtml(refDes: string, h: BatteryHolder, showExpert: boolean): string {
  const group = (title: string, body: string): string => `<section class="holder-group"><h3>${escapeHtml(title)}</h3>${body}</section>`;
  const pack = cellPackLabel({ size: h.cell, chemistry: 'alkaline' }, h.cells);
  return `
    <div class="modal-card holder-card">
      <div class="modal-head">
        <div><h2 id="holderCardTitle">${escapeHtml(t('holder.title'))}</h2><p>${escapeHtml(`${refDes} · ${pack}`)}</p></div>
        <button type="button" class="btn btn-ghost" data-holder-close>${escapeHtml(t('modal.close'))}</button>
      </div>
      <div class="holder-body dialog-body" tabindex="0">
        <div class="holder-view">
          <div class="holder-picture" data-holder-drawing></div>
          <ul class="holder-notes" role="status" data-holder-notes></ul>
        </div>
        <div class="holder-fields">
          <p>${escapeHtml(t('holder.intro'))}</p>
          ${sheetHtml(h)}
          ${group(t('holder.outline'), OUTLINE_ROWS.map(measureRowHtml).join(''))}
          ${h.mount === 'soldered' ? '' : group(t('holder.holes'), choiceRowHtml(PATTERN, h, showExpert) + HOLE_ROWS.map(measureRowHtml).join('') + choiceRowHtml(SPAN, h, showExpert) + pointsHtml(HOLE_POINTS))}
          ${group(t('holder.connection'), choiceRowHtml(CONNECTION, h, showExpert) + choiceRowHtml(EXIT, h, showExpert) + `<div data-holder-pins>${PIN_ROWS.map(measureRowHtml).join('')}${pointsHtml(PIN_POINTS)}</div>`)}
          <div data-holder-reset><button type="button" class="btn btn-sm">${escapeHtml(t('holder.reset'))}</button></div>
        </div>
      </div>
    </div>`;
}

const setHidden = (el: HTMLElement | null, isHidden: boolean): void => { if (el) el.hidden = isHidden; };

/**
 * Opens the card for a battery. `onChange` gets every finished input; an empty text takes an entry back, then data sheet or
 * rule count again. The card closes itself, and what was typed last is taken over then too.
 */
export function openHolderCard(part: CircuitPartInstance, onChange: (patch: HolderPatch) => void): void {
  let params = part.params;
  let rangeNote = '';

  const root = document.createElement('div');
  root.className = 'modal hidden';
  root.id = 'holderCard';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'holderCardTitle');
  root.innerHTML = cardHtml(part.refDes, resolveBatteryHolder(params), settingsStore.getBasePreset() === 'professional');
  document.body.append(root);
  const one = (selector: string): HTMLElement | null => root.querySelector<HTMLElement>(selector);
  const all = <T extends HTMLElement>(selector: string): T[] => Array.from(root.querySelectorAll<T>(selector));

  /** D and G are shown the way they are measured, so a value of the data sheet can be compared with the calipers. */
  function shownMm(row: MeasureRow, h: BatteryHolder, isInner: boolean): number | null {
    const mm = row.value(h)?.mm;
    if (mm === undefined) return null;
    return isInner && (row.id === 'distance' || row.id === 'across') && h.holes?.diameter ? mm - h.holes.diameter.mm : mm;
  }

  function notes(h: BatteryHolder, isInner: boolean): string {
    const { holes } = h;
    const measured = isInner && holes?.distance?.source === 'measured' && holes.diameter ? holes : null;
    const sum = measured
      ? t('holder.spanSum', {
          inner: formatMm(measured.distance!.mm - measured.diameter!.mm), diameter: formatMm(measured.diameter!.mm), sum: formatMm(measured.distance!.mm)
        })
      : '';
    const warnings = [rangeNote, missingText(h), ...holderProblems(h)].filter(Boolean);
    const hints = [sum, h.mount === 'screwed' && holes && holes.at.length > 0 ? t('holder.paper') : ''].filter(Boolean);
    return [...warnings.map((text) => `<li class="is-warn">${escapeHtml(text)}</li>`), ...hints.map((text) => `<li>${escapeHtml(text)}</li>`)].join('');
  }

  /** Drawing, sources, notes and which fields there are. The numbers in the fields stay as they were typed. */
  function show(now: CircuitPartInstance['params']): void {
    const h = resolveBatteryHolder(now);
    const isInner = readHolderEntries(now).holderHoleSpan === 'inner';
    one('[data-holder-drawing]')!.innerHTML = renderHolderDrawing(h);
    const text = notes(h, isInner);
    const list = one('[data-holder-notes]')!;
    if (list.innerHTML !== text) list.innerHTML = text;
    for (const row of ROWS) {
      const field = one(`[data-holder-mm="${row.key}"]`) as HTMLInputElement | null;
      if (!field) continue;
      const value = row.value(h);
      const mm = shownMm(row, h, isInner);
      setHidden(one(`[data-holder-row="${row.key}"]`), !row.isShown(h));
      field.placeholder = mm === null ? '' : formatNumber(mm, 0, 2);
      const source = one(`[data-holder-src="${row.key}"]`)!;
      const isMissing = !value && REQUIRED.has(row.key);
      source.textContent = value ? sourceName(value.source) : isMissing ? t('holder.srcMissing') : '';
      source.className = `holder-src is-${value?.source ?? (isMissing ? 'missing' : 'none')}`;
    }
    for (const row of CHOICES) {
      setHidden(one(`[data-holder-row="${row.key}"]`), !row.isShown(h));
      const select = one(`[data-holder-choice="${row.key}"]`) as HTMLSelectElement | null;
      if (select) select.value = row.value(h, now);
    }
    for (const block of POINTS) showPoints(block, h);
    setHidden(one('[data-holder-pins]'), h.connection !== 'pins');
    setHidden(one('[data-holder-reset]'), !Object.keys(readHolderEntries(now)).some((k) => CARD_KEYS.some((own) => own === k)));
  }

  /** One row more than there are points, so the next one can be typed in. */
  function showPoints(block: PointsBlock, h: BatteryHolder): void {
    setHidden(one(`[data-holder-row="${block.key}"]`), !block.isShown(h));
    const sheet = block.sheet(h);
    const rows = Array.from({ length: block.max }, (_, i) => pointFields(block, i));
    const used = rows.reduce((n, fields, i) => (fields.some((el) => el.value !== '') ? i + 1 : n), sheet.length);
    rows.forEach((fields, i) => {
      fields.forEach((el, axis) => { el.placeholder = sheet[i] ? formatNumber(sheet[i][axis], 0, 2) : ''; });
      setHidden(one(`[data-holder-point-row="${block.key}:${i}"]`), i > used);
    });
  }

  const pointFields = (block: PointsBlock, i: number): HTMLInputElement[] =>
    all<HTMLInputElement>(`[data-holder-point="${block.key}"][data-i="${i}"]`);

  /** Writes the stored entries into the fields. Only for the start and after a reset. */
  function fill(): void {
    const e = readHolderEntries(params);
    for (const { key } of ROWS) {
      const field = one(`[data-holder-mm="${key}"]`) as HTMLInputElement | null;
      if (field) field.value = e[key] === undefined ? '' : String(e[key]);
    }
    for (const block of POINTS) {
      const points = parseHolderPoints(e[block.key], block.max) ?? [];
      for (let i = 0; i < block.max; i++) pointFields(block, i).forEach((el, axis) => { el.value = points[i] ? String(points[i][axis]) : ''; });
    }
  }

  /** What the field says, or `null` as long as it cannot be used. */
  function readMeasure(field: HTMLInputElement): HolderPatch | null {
    const key = field.dataset.holderMm as HolderMeasure;
    if (field.value === '') return field.validity.badInput ? null : { [key]: '' };
    const [min, max] = HOLDER_RANGES[key];
    const mm = Number(field.value);
    return mm >= min && mm <= max ? { [key]: mm } : null;
  }

  /** The complete points in order. A coordinate left empty comes from the data sheet, if that has one. */
  function readPoints(block: PointsBlock): HolderPatch | null {
    const rows = Array.from({ length: block.max }, (_, i) => pointFields(block, i));
    if (rows.every((fields) => fields.every((el) => el.value === '' && !el.validity.badInput))) return { [block.key]: '' };
    const sheet = block.sheet(resolveBatteryHolder(params));
    const points = rows
      .map((fields, i) => fields.map((el, axis) => (el.value === '' ? (sheet[i]?.[axis] ?? NaN) : Number(el.value))))
      .filter((p) => p.every((mm) => mm >= 0 && mm <= 300));
    const isEnough = points.length >= (block === PIN_POINTS ? 2 : 1);
    return isEnough ? { [block.key]: formatHolderPoints(points.map(([x, y]) => [x, y] as const)) } : null;
  }

  const readField = (el: HTMLInputElement): HolderPatch | null =>
    el.dataset.holderMm ? readMeasure(el) : readPoints(POINTS.find((b) => b.key === el.dataset.holderPoint)!);

  function commit(patch: HolderPatch): void {
    const isNew = Object.entries(patch).some(([key, value]) => (params[key] ?? '') !== value);
    params = { ...params, ...patch };
    if (isNew) onChange(patch);
  }

  function onChoice(select: HTMLSelectElement): void {
    const row = CHOICES.find((c) => c.key === select.dataset.holderChoice)!;
    // What the data sheet or the rule says anyway is not an entry
    const usual = row.value(resolveBatteryHolder({ ...params, [row.key]: '' }), { ...params, [row.key]: '' });
    commit({ [row.key]: select.value === usual ? '' : select.value });
    show(params);
  }

  root.addEventListener('input', (ev) => {
    if (!(ev.target instanceof HTMLInputElement)) return;
    rangeNote = '';
    const patch = readField(ev.target);
    if (patch === null && ev.target.dataset.holderMm) ev.target.setAttribute('aria-invalid', 'true');
    else ev.target.removeAttribute('aria-invalid');
    if (patch) show({ ...params, ...patch });
  });

  root.addEventListener('change', (ev) => {
    if (ev.target instanceof HTMLSelectElement) return onChoice(ev.target);
    if (!(ev.target instanceof HTMLInputElement)) return;
    const field = ev.target;
    const patch = readField(field);
    if (patch) commit(patch);
    else if (field.dataset.holderMm) {
      // Not taken: the field shows again what counts, and the note says what it takes
      const row = ROWS.find((r) => r.key === field.dataset.holderMm)!;
      const [min, max] = HOLDER_RANGES[row.key];
      rangeNote = t('holder.range', { field: row.id ? measureName(row.id) : row.name(), min: formatMm(min), max: formatMm(max) });
      field.value = String(readHolderEntries(params)[row.key] ?? '');
      field.removeAttribute('aria-invalid');
    }
    show(params);
  });

  function close(): void {
    const el = document.activeElement;
    if (el instanceof HTMLInputElement && root.contains(el)) el.blur(); // sends `change` for what was typed last
    document.removeEventListener('keydown', onKey, true);
    closeDialog(root);
    root.remove();
  }
  function onKey(ev: KeyboardEvent): void {
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopPropagation(); // the selection behind the card stays
    close();
  }

  one('[data-holder-close]')!.addEventListener('click', close);
  root.addEventListener('click', (ev) => { if (ev.target === root) close(); });
  one('[data-holder-reset] button')!.addEventListener('click', () => {
    rangeNote = '';
    commit(Object.fromEntries(CARD_KEYS.filter((k) => k in params).map((k) => [k, ''])));
    fill();
    show(params);
  });
  document.addEventListener('keydown', onKey, true);

  fill();
  show(params);
  openDialog(root, one('.holder-body'));
}
