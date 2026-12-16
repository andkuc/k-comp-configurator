// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Inspector Panel & Event Binding for Configurable Metric Mounting Holes & Hex Standoffs / Round Spacers (M2..M5)
import {
  deriveStandoffFasteners,
  getFootprintDef,
  getMetricHardwareSpec,
  inferThreadFromDrillMm,
  JUMPER_PITCH_PRESETS_MM,
  METRIC_THREAD_SIZES,
  normalizeStandoffParams,
  parseJumperPitchMm,
  STANDOFF_LENGTH_PRESETS_MM
} from '../../../core/shield';
import { escapeHtml } from '../../../core/state';
import type {
  MetricThreadSize,
  MountingSide,
  PlacedShieldPart,
  ShieldStandoffParams,
  StandoffForm,
  StandoffMaterial,
  StandoffThreadGender
} from '../../../types';
import type { WorkspaceContext } from '../../types';
import type { ShieldSessionStore } from './session-store';

export function renderMechPartControlsHtml(
  part: PlacedShieldPart,
  store: ShieldSessionStore,
  t: WorkspaceContext['t']
): string {
  // Case 0: Wire Jumper (0 Ohm bridge for single-sided classroom PCBs)
  if (part.role === 'jumper') {
    const curPitch = parseJumperPitchMm(part.footprintId) ?? 10.16;
    const curNet = part.padNets['1'] || '';
    const pitchChips = JUMPER_PITCH_PRESETS_MM.map(
      (rm) =>
        `<button type="button" class="btn btn-xs ${Math.abs(curPitch - rm) < 0.05 ? 'btn-primary' : ''}" data-jmp-pitch="${rm}">${rm}</button>`
    ).join('');
    const netOpts = [
      `<option value="" ${!curNet ? 'selected' : ''}>${escapeHtml(t('shield.jumperAutoNet'))}</option>`,
      ...(store.doc?.nets || []).map(
        (n) => `<option value="${escapeHtml(n.id)}" ${n.id === curNet ? 'selected' : ''}>${escapeHtml(n.label)}</option>`
      )
    ].join('');
    return `
      <div class="shield-mech-cfg" data-jmp-part-id="${escapeHtml(part.id)}">
        <div class="shield-field">
          <span>${escapeHtml(t('shield.jumperPitch'))}</span>
          <div class="shield-prop-actions" style="flex-wrap:wrap">${pitchChips}</div>
        </div>
        <label class="shield-field">
          <span>${escapeHtml(t('shield.jumperNet'))}</span>
          <select class="shield-select shield-select-full" data-jmp-net>${netOpts}</select>
        </label>
        <p class="shield-muted" style="font-size:var(--fs-2xs);margin:2px 0 0">${escapeHtml(t('shield.jumperHint'))}</p>
      </div>`;
  }

  const isMech = part.role === 'mounting-hole' || part.role === 'standoff';
  if (!isMech) return '';

  const stackMm = store.assembly ? Math.round((store.assembly.stackHeightUm / 1000) * 10) / 10 : 11;

  // Case A: Plain Mounting Hole (no standoff equipped yet)
  if (!part.standoff) {
    const fp = getFootprintDef(part.footprintId);
    const drillMm = Math.round(((fp?.pads[0]?.drillUm ?? 3200) / 1000) * 10) / 10;
    const exactMetric = METRIC_THREAD_SIZES.find((th) => Math.abs(getMetricHardwareSpec(th).drillMm - drillMm) < 0.04);
    const threadOpts = [
      ...METRIC_THREAD_SIZES.map(
        (th) => `<option value="${th}" ${th === exactMetric ? 'selected' : ''}>${th} (Ø${getMetricHardwareSpec(th).drillMm.toFixed(1)} mm)</option>`
      ),
      `<option value="__custom__" ${!exactMetric ? 'selected' : ''}>${escapeHtml(t('shield.holeCustom'))} (Ø${drillMm.toFixed(1)} mm)</option>`
    ].join('');

    return `
      ${
        !part.locked
          ? `<label class="shield-field">
               <span>${escapeHtml(t('shield.standoffThread'))}</span>
               <select class="shield-select shield-select-full" data-mech-hole-thread="${escapeHtml(part.id)}">${threadOpts}</select>
             </label>
             <label class="shield-field">
               <span>${escapeHtml(t('shield.holeDiameter'))}</span>
               <input type="number" class="shield-silk-input" min="1" max="15" step="0.1" value="${drillMm.toFixed(1)}" data-mech-hole-diam="${escapeHtml(part.id)}"/>
             </label>`
          : ''
      }
      <div class="shield-prop-actions">
        <button type="button" class="btn btn-xs btn-primary" data-mech-equip-one="${escapeHtml(part.id)}">⬡ ${escapeHtml(
          part.locked ? t('shield.equipStandoff') : t('shield.convertToStandoff')
        )}</button>
      </div>`;
  }

  // Case B: Configured Hex Standoff or Round Spacer (standalone or attached to locked board hole)
  const sp = normalizeStandoffParams(part.standoff);
  const spec = getMetricHardwareSpec(sp.thread);
  const fasteners = deriveStandoffFasteners(sp, (store.doc?.outline.thicknessUm || 1600) / 1000);
  const fastenerSummary =
    fasteners.length > 0 ? fasteners.map((f) => `${f.quantity}× ${f.comment}`).join(' + ') : '—';

  const threadOpts = METRIC_THREAD_SIZES.map(
    (th) => `<option value="${th}" ${th === sp.thread ? 'selected' : ''}>${th} (Ø${getMetricHardwareSpec(th).drillMm.toFixed(1)} · SW${getMetricHardwareSpec(th).hexAcrossFlatsMm})</option>`
  ).join('');

  const presetChips = STANDOFF_LENGTH_PRESETS_MM.map(
    (len) =>
      `<button type="button" class="btn btn-xs ${Math.abs(sp.lengthMm - len) < 0.05 ? 'btn-primary' : ''}" data-st-len-preset="${len}">${len}</button>`
  ).join('');

  const matOpts: Array<{ id: StandoffMaterial; label: string }> = [
    { id: 'brass', label: t('shield.matBrass') },
    { id: 'nylon-black', label: t('shield.matNylonBlack') },
    { id: 'nylon-white', label: t('shield.matNylonWhite') },
    { id: 'steel', label: t('shield.matSteel') }
  ];

  const isHex = sp.form === 'hex';
  return `
    <div class="shield-mech-cfg" data-mech-part-id="${escapeHtml(part.id)}">
      ${
        !part.locked
          ? `<label class="shield-field">
               <span>${escapeHtml(t('shield.standoffThread'))}</span>
               <select class="shield-select shield-select-full" data-st-thread>${threadOpts}</select>
             </label>`
          : `<div class="shield-kv"><span>${escapeHtml(t('shield.standoffThread'))}</span><strong>${escapeHtml(sp.thread)} · SW${spec.hexAcrossFlatsMm}</strong></div>`
      }
      <div class="shield-field">
        <span>${escapeHtml(t('shield.standoffForm'))}</span>
        <div class="shield-prop-actions">
          <button type="button" class="btn btn-xs ${isHex ? 'btn-primary' : ''}" data-st-form="hex">⬡ ${escapeHtml(t('shield.standoffHex'))}</button>
          <button type="button" class="btn btn-xs ${!isHex ? 'btn-primary' : ''}" data-st-form="round">◯ ${escapeHtml(t('shield.standoffRound'))}</button>
        </div>
      </div>
      ${
        isHex
          ? `<div class="shield-field">
               <span>${escapeHtml(t('shield.standoffGender'))}</span>
               <div class="shield-prop-actions">
                 <button type="button" class="btn btn-xs ${sp.gender === 'ff' ? 'btn-primary' : ''}" data-st-gender="ff">F/F</button>
                 <button type="button" class="btn btn-xs ${sp.gender === 'mf' ? 'btn-primary' : ''}" data-st-gender="mf">M/F</button>
                 <button type="button" class="btn btn-xs ${sp.gender === 'mm' ? 'btn-primary' : ''}" data-st-gender="mm">M/M</button>
                 ${
                   sp.gender === 'mf'
                     ? `<button type="button" class="btn btn-xs ${sp.flipStud ? 'btn-primary' : ''}" data-st-flip-stud>${escapeHtml(t('shield.standoffFlipStud'))}</button>`
                     : ''
                 }
               </div>
             </div>`
          : ''
      }
      <div class="shield-field">
        <span>${escapeHtml(t('shield.standoffLength'))}</span>
        <div class="shield-prop-actions">
          <input type="number" class="shield-silk-input" style="max-width:74px" min="3" max="40" step="0.5" value="${sp.lengthMm}" data-st-len-input/>
          <button type="button" class="btn btn-xs" data-st-len-preset="${stackMm}">${escapeHtml(t('shield.standoffMatchStack'))} (${stackMm} mm)</button>
        </div>
        <div class="shield-prop-actions" style="flex-wrap:wrap;margin-top:4px">${presetChips}</div>
      </div>
      <label class="shield-field">
        <span>${escapeHtml(t('shield.standoffMaterial'))}</span>
        <select class="shield-select shield-select-full" data-st-mat>
          ${matOpts.map((m) => `<option value="${m.id}" ${m.id === sp.material ? 'selected' : ''}>${escapeHtml(m.label)}</option>`).join('')}
        </select>
      </label>
      <div class="shield-field">
        <span>${escapeHtml(t('shield.standoffSide'))}</span>
        <div class="shield-prop-actions">
          <button type="button" class="btn btn-xs ${part.side === 'bottom' ? 'btn-primary' : ''}" data-st-side="bottom">${escapeHtml(t('shield.standoffSideBottom'))}</button>
          <button type="button" class="btn btn-xs ${part.side === 'top' ? 'btn-primary' : ''}" data-st-side="top">${escapeHtml(t('shield.standoffSideTop'))}</button>
        </div>
      </div>
      <label class="shield-field" style="flex-direction:row;align-items:center;gap:6px;cursor:pointer">
        <input type="checkbox" data-st-fasteners ${sp.includeFasteners !== false ? 'checked' : ''}/>
        <span>${escapeHtml(t('shield.standoffFasteners'))}</span>
      </label>
      <div class="shield-muted" style="font-size:var(--fs-2xs)">${escapeHtml(fastenerSummary)}</div>
      ${
        part.locked
          ? `<div class="shield-prop-actions" style="margin-top:4px">
               <button type="button" class="btn btn-xs btn-danger" data-mech-unequip="${escapeHtml(part.id)}">✕ ${escapeHtml(t('shield.removeStandoff'))}</button>
             </div>`
          : ''
      }
    </div>`;
}

export function bindMechInspectorEvents(
  host: HTMLElement,
  store: ShieldSessionStore,
  onChanged: () => void
): void {
  host.querySelector<HTMLElement>('[data-mech-equip-all]')?.addEventListener('click', () => {
    store.equipAllBoardHoles();
    onChanged();
  });

  host.querySelector<HTMLSelectElement>('[data-mech-hole-thread]')?.addEventListener('change', (ev) => {
    const sel = ev.currentTarget as HTMLSelectElement;
    const pid = sel.dataset.mechHoleThread;
    if (pid && sel.value && sel.value !== '__custom__') {
      store.changeMountingHoleThread(pid, sel.value as MetricThreadSize);
      onChanged();
    }
  });

  host.querySelector<HTMLInputElement>('[data-mech-hole-diam]')?.addEventListener('change', (ev) => {
    const inp = ev.currentTarget as HTMLInputElement;
    const pid = inp.dataset.mechHoleDiam;
    const val = Number(inp.value);
    if (pid && Number.isFinite(val)) {
      store.changeMountingHoleDiameter(pid, val);
      onChanged();
    }
  });

  const jmpCfg = host.querySelector<HTMLElement>('[data-jmp-part-id]');
  if (jmpCfg?.dataset.jmpPartId) {
    const jpid = jmpCfg.dataset.jmpPartId;
    jmpCfg.querySelectorAll<HTMLElement>('[data-jmp-pitch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rm = Number(btn.dataset.jmpPitch);
        if (Number.isFinite(rm)) {
          store.updateJumper(jpid, { pitchMm: rm });
          onChanged();
        }
      });
    });
    jmpCfg.querySelector<HTMLSelectElement>('[data-jmp-net]')?.addEventListener('change', (ev) => {
      const val = (ev.currentTarget as HTMLSelectElement).value;
      store.updateJumper(jpid, { netId: val || null });
      onChanged();
    });
  }

  host.querySelector<HTMLElement>('[data-mech-equip-one]')?.addEventListener('click', (ev) => {
    const pid = (ev.currentTarget as HTMLElement).dataset.mechEquipOne;
    if (pid) {
      store.equipHoleWithStandoff(pid);
      onChanged();
    }
  });

  host.querySelector<HTMLElement>('[data-mech-unequip]')?.addEventListener('click', (ev) => {
    const pid = (ev.currentTarget as HTMLElement).dataset.mechUnequip;
    if (pid) {
      store.removeStandoffFromHole(pid);
      onChanged();
    }
  });

  const cfg = host.querySelector<HTMLElement>('[data-mech-part-id]');
  if (!cfg) return;
  const pid = cfg.dataset.mechPartId;
  if (!pid) return;

  const patch = (next: Partial<ShieldStandoffParams>, side?: MountingSide): void => {
    store.updateStandoff(pid, next, side);
    onChanged();
  };

  cfg.querySelector<HTMLSelectElement>('[data-st-thread]')?.addEventListener('change', (ev) => {
    patch({ thread: (ev.currentTarget as HTMLSelectElement).value as MetricThreadSize });
  });
  cfg.querySelectorAll<HTMLElement>('[data-st-form]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const form = btn.dataset.stForm as StandoffForm;
      patch({ form, gender: form === 'round' ? 'through' : 'ff' });
    });
  });
  cfg.querySelectorAll<HTMLElement>('[data-st-gender]').forEach((btn) => {
    btn.addEventListener('click', () => {
      patch({ gender: btn.dataset.stGender as StandoffThreadGender });
    });
  });
  cfg.querySelector<HTMLElement>('[data-st-flip-stud]')?.addEventListener('click', () => {
    const cur = store.doc?.parts.find((p) => p.id === pid)?.standoff;
    patch({ flipStud: !cur?.flipStud });
  });
  cfg.querySelectorAll<HTMLElement>('[data-st-len-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const v = Number(btn.dataset.stLenPreset);
      if (Number.isFinite(v)) patch({ lengthMm: v });
    });
  });
  cfg.querySelector<HTMLInputElement>('[data-st-len-input]')?.addEventListener('change', (ev) => {
    const v = Number((ev.currentTarget as HTMLInputElement).value);
    if (Number.isFinite(v)) patch({ lengthMm: v });
  });
  cfg.querySelector<HTMLSelectElement>('[data-st-mat]')?.addEventListener('change', (ev) => {
    patch({ material: (ev.currentTarget as HTMLSelectElement).value as StandoffMaterial });
  });
  cfg.querySelectorAll<HTMLElement>('[data-st-side]').forEach((btn) => {
    btn.addEventListener('click', () => {
      patch({}, btn.dataset.stSide as MountingSide);
    });
  });
  cfg.querySelector<HTMLInputElement>('[data-st-fasteners]')?.addEventListener('change', (ev) => {
    patch({ includeFasteners: (ev.currentTarget as HTMLInputElement).checked });
  });
}
