// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lazy-Loaded Split-Screen Module Guide Preview Editor (?doc-editor) — Works in Dev (Save to Disk) & Production (Copy/Download)
import { listBoards } from '../boards';
import {
  CATALOG, getDriverForComponent, getDriverPackForProfile, getExactModuleGuide,
  getLocalizedDriverEntry, getRawModuleGuideMarkdown, loadDriverPackL10n, loadModuleGuides,
  mergeModuleGuideWithEnFallback, moduleGuideToPhysicsGuide, parseModuleGuideMarkdown,
  serializeModuleGuideMarkdown, setRuntimeModuleGuideOverride, validateModuleGuideDoc
} from '../catalog';
import { resolveAssetUrl } from '../core/constants';
import { escapeHtml } from '../core/html';
import { t } from '../i18n/index';
import { noLibraryComment } from './api-compat-badge';
import type { ComponentDef, ModuleDocQuality, ModuleGuideDoc, SignalFlowDirection } from '../types';
import { showToast } from './dom-utils';
import { badgeClass } from './inspector';
import { bindUnifiedInfoSectionEvents, buildUnifiedInfoSections, type HardwareFactItem, type SignalFlowSpec } from './modals/info-sections';

const STYLE_ID = 'kcompDocEditorStyles';
const ROOT_ID = 'kcompDocEditorOverlay';
const SUPPORTED_LOCALES = ['en', 'de', 'sq'] as const;

const EDITOR_CSS = `
#${ROOT_ID}{position:fixed;inset:0;z-index:2000;background:rgba(2,6,23,.82);backdrop-filter:blur(4px);display:flex;align-items:stretch;justify-content:center;padding:16px;border:0 solid transparent;border-width:var(--safe-top) var(--safe-right) max(var(--safe-bottom),var(--keyboard-h,0px)) var(--safe-left)}
#${ROOT_ID}.hidden{display:none}
.de-shell{background:var(--bg-panel,#0f172a);color:var(--text,#e2e8f0);border:1px solid var(--border,#334155);border-radius:12px;width:100%;max-width:1480px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.55)}
.de-head{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;padding:10px 14px;border-bottom:1px solid var(--border,#334155);background:var(--bg-elevated,#111c33)}
.de-head-left,.de-head-right{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.de-title{font-weight:700;font-size:14px;margin-right:4px}
.de-body{display:grid;grid-template-columns:minmax(360px,1fr) minmax(380px,1.05fr);flex:1;min-height:0}
.de-pane{display:flex;flex-direction:column;min-height:0;overflow:auto;padding:14px}
.de-pane-edit{border-right:1px solid var(--border,#334155);gap:10px}
.de-pane-preview{background:var(--bg,#0b1120)}
.de-grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.de-field{display:flex;flex-direction:column;gap:4px}
.de-field label{font-size:11px;font-weight:600;color:var(--text-muted,#94a3b8);text-transform:uppercase;letter-spacing:.03em}
.de-field input,.de-field select,.de-field textarea{background:var(--bg,#0b1120);color:var(--text,#e2e8f0);border:1px solid var(--border,#334155);border-radius:6px;padding:7px 9px;font-size:12.5px;font-family:inherit}
.de-field textarea{resize:vertical;min-height:68px;line-height:1.45}
.de-field textarea.de-mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px}
.de-raw-area{flex:1;min-height:420px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;line-height:1.5;background:var(--bg,#0b1120);color:var(--text,#e2e8f0);border:1px solid var(--border,#334155);border-radius:8px;padding:10px;resize:none}
.de-status{padding:7px 10px;border-radius:6px;font-size:12px;border:1px solid var(--border,#334155);background:rgba(15,23,42,.5)}
.de-status.is-err{border-color:#ef4444;background:rgba(239,68,68,.12);color:#fecaca}
.de-status.is-ok{border-color:#10b981;background:rgba(16,185,129,.12);color:#a7f3d0}
.de-tabs{display:inline-flex;border:1px solid var(--border,#334155);border-radius:6px;overflow:hidden}
.de-tab{background:transparent;color:var(--text-muted,#94a3b8);border:0;padding:4px 10px;font-size:12px;font-weight:600;cursor:pointer}
.de-tab.active{background:var(--accent,#0ea5e9);color:#fff}
.de-preview-head{margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid var(--border,#334155)}
.de-preview-head h2{margin:0 0 2px;font-size:18px}
@media(max-width:1023px){.de-body{grid-template-columns:1fr}.de-pane-edit{border-right:0;border-bottom:1px solid var(--border,#334155)}}
`;

async function computeSourceHash8(raw: string): Promise<string> {
  const norm = `${String(raw || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trimEnd()}\n`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const bytes = new TextEncoder().encode(norm);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 8);
  }
  return '';
}

function parsePitfallLines(raw: string): Array<{ severity: 'critical' | 'warning' | 'tip'; text: string }> {
  const out: Array<{ severity: 'critical' | 'warning' | 'tip'; text: string }> = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const m = trimmed.match(/^(critical|warning|tip)\s*:\s*(.+)$/i);
    if (m) {
      out.push({ severity: m[1].toLowerCase() as 'critical' | 'warning' | 'tip', text: m[2].trim() });
    } else {
      out.push({ severity: 'warning', text: trimmed });
    }
  }
  return out;
}

function formatPitfallLines(doc: ModuleGuideDoc): string {
  return doc.hardwarePitfalls.map((p) => `${p.severity}: ${p.text}`).join('\n');
}

function injectStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = EDITOR_CSS;
  document.head.appendChild(st);
}

async function probeDevSaveSupport(): Promise<boolean> {
  try {
    const res = await fetch('/__kcomp-dev/doc-editor/ping', { method: 'GET' });
    if (!res.ok) return false;
    const data = (await res.json()) as { ok?: boolean };
    return Boolean(data?.ok);
  } catch {
    return false;
  }
}

export async function mountDocEditor(initialModuleId?: string): Promise<void> {
  injectStyles();
  await Promise.all(SUPPORTED_LOCALES.map((loc) => loadModuleGuides(loc)));

  const existing = document.getElementById(ROOT_ID);
  if (existing) existing.remove();

  const modules = CATALOG.components;
  const boards = listBoards();
  let curModuleId =
    initialModuleId && modules.some((m) => m.id === initialModuleId)
      ? initialModuleId
      : (modules[0]?.id || 'bmp280');
  let curLocale: (typeof SUPPORTED_LOCALES)[number] = 'en';
  let curBoardId = boards[0]?.id || '';
  let editMode: 'form' | 'raw' = 'form';
  let canSaveToDisk = await probeDevSaveSupport();
  const drafts = new Map<string, string>();

  const draftKey = (modId: string, loc: string) => `${modId}:${loc}`;
  const getDraftMarkdown = (modId: string, loc: string): string => {
    const k = draftKey(modId, loc);
    if (drafts.has(k)) return drafts.get(k)!;
    const raw = getRawModuleGuideMarkdown(modId, loc);
    if (raw) return raw;
    const enRaw = getRawModuleGuideMarkdown(modId, 'en') || '';
    return enRaw;
  };

  const overlay = document.createElement('div');
  overlay.id = ROOT_ID;
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Module Guide Editor');

  overlay.innerHTML = `
    <div class="de-shell">
      <div class="de-head">
        <div class="de-head-left">
          <span class="de-title">📝 Module Guide Editor</span>
          <select id="deModSelect" class="select-ctrl" aria-label="Module"></select>
          <div id="deLocTabs" class="de-tabs" role="tablist">
            ${SUPPORTED_LOCALES.map((l) => `<button type="button" class="de-tab ${l === curLocale ? 'active' : ''}" data-de-loc="${l}">${l.toUpperCase()}</button>`).join('')}
          </div>
          <select id="deBoardSelect" class="select-ctrl" aria-label="Preview board"></select>
          <div id="deModeTabs" class="de-tabs">
            <button type="button" class="de-tab active" data-de-mode="form">Form</button>
            <button type="button" class="de-tab" data-de-mode="raw">Raw .md</button>
          </div>
        </div>
        <div class="de-head-right">
          <button type="button" id="deBtnStampHash" class="btn btn-ghost btn-sm hidden">Refresh sourceHash</button>
          <button type="button" id="deBtnSaveDisk" class="btn btn-primary btn-sm ${canSaveToDisk ? '' : 'hidden'}">💾 Save to Disk</button>
          <button type="button" id="deBtnApplyLive" class="btn btn-ghost btn-sm">✓ Apply Live</button>
          <button type="button" id="deBtnCopy" class="btn btn-ghost btn-sm">📋 Copy .md</button>
          <button type="button" id="deBtnDownload" class="btn btn-ghost btn-sm">⬇ Download .md</button>
          <button type="button" id="deBtnClose" class="btn btn-ghost btn-sm">Close</button>
        </div>
      </div>
      <div class="de-body">
        <div class="de-pane de-pane-edit" id="deEditPane"></div>
        <div class="de-pane de-pane-preview" id="dePreviewPane"></div>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const modSelect = overlay.querySelector<HTMLSelectElement>('#deModSelect')!;
  modSelect.innerHTML = modules
    .map((m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.id)} — ${escapeHtml(m.name)}</option>`)
    .join('');
  modSelect.value = curModuleId;

  const boardSelect = overlay.querySelector<HTMLSelectElement>('#deBoardSelect')!;
  boardSelect.innerHTML = boards
    .map((b) => `<option value="${escapeHtml(b.id)}">Preview: ${escapeHtml(b.shortName)}</option>`)
    .join('');
  boardSelect.value = curBoardId;

  const editPane = overlay.querySelector<HTMLElement>('#deEditPane')!;
  const previewPane = overlay.querySelector<HTMLElement>('#dePreviewPane')!;
  const stampBtn = overlay.querySelector<HTMLButtonElement>('#deBtnStampHash')!;
  const saveDiskBtn = overlay.querySelector<HTMLButtonElement>('#deBtnSaveDisk')!;

  const renderPreview = async (): Promise<void> => {
    const def: ComponentDef | undefined = modules.find((m) => m.id === curModuleId);
    if (!def) return;
    const board = boards.find((b) => b.id === curBoardId) || boards[0];
    const activePack = getDriverPackForProfile(board.defaultCodeProfile, board.mcu, board.defaultDriverPackId);
    if (activePack) {
      await loadDriverPackL10n(activePack.packId, curLocale);
    }

    const rawMd = getDraftMarkdown(curModuleId, curLocale);
    const parsedExact = parseModuleGuideMarkdown(rawMd, curModuleId, curLocale);
    const enRaw = getDraftMarkdown(curModuleId, 'en');
    const enParsed = curLocale === 'en' ? parsedExact : parseModuleGuideMarkdown(enRaw, curModuleId, 'en');
    const effective = curLocale === 'en' ? parsedExact : (mergeModuleGuideWithEnFallback(parsedExact, enParsed) || parsedExact);
    const valRes = validateModuleGuideDoc(parsedExact, curLocale === 'en');

    const enHash = await computeSourceHash8(enRaw);
    const hashStatus =
      curLocale === 'en'
        ? `Canonical EN · SHA-256: ${enHash || 'n/a'}`
        : parsedExact.sourceHash === enHash
          ? `sourceHash OK (${parsedExact.sourceHash})`
          : `sourceHash STALE (has ${parsedExact.sourceHash || 'none'}, EN is ${enHash})`;

    stampBtn.classList.toggle('hidden', curLocale === 'en' || parsedExact.sourceHash === enHash);

    const statusEl = editPane.querySelector<HTMLElement>('#deValidationBox');
    if (statusEl) {
      statusEl.className = `de-status ${valRes.valid ? 'is-ok' : 'is-err'}`;
      statusEl.textContent = valRes.valid
        ? `✓ Valid guide.${curLocale}.md — ${hashStatus}`
        : `⚠ ${valRes.errors.join(' | ')}`;
    }

    const physicsGuide = moduleGuideToPhysicsGuide(effective);
    const activeDriver = activePack ? getDriverForComponent(def.id, board.defaultCodeProfile, board.mcu, board.defaultDriverPackId) : null;
    const driverL10n = activePack && activeDriver ? getLocalizedDriverEntry(activePack.packId, activeDriver.driverId, curLocale) : null;
    const effectiveSram = activeDriver ? activeDriver.sramBytes.default : (def.sram || 0);

    const rawFlowSteps = physicsGuide.flow || [];
    const flowSteps = rawFlowSteps.map((s) => s.replace(/\bK-Comp(?:\s+V2)?\b/g, board.shortName));
    const signalFlow: SignalFlowSpec | null = flowSteps.length
      ? { dir: physicsGuide.flowDir, steps: flowSteps, note: physicsGuide.flowNote || '' }
      : null;

    const fallbackFacts: HardwareFactItem[] = [
      { label: t('info.factInterface'), value: def.interface },
      ...(def.i2cAddr ? [{ label: t('info.factI2cAddr'), value: def.secondI2cAddr ? `${def.i2cAddr} (Alt: ${def.secondI2cAddr})` : def.i2cAddr }] : []),
      ...(def.voltage ? [{ label: t('info.factVoltage'), value: def.voltage }] : []),
      { label: t('info.factCurrent'), value: `~${def.currentMa || 0} mA` },
      ...(effectiveSram > 0 ? [{ label: t('info.factSram'), value: `~${effectiveSram} B` }] : [])
    ];

    const packTpl = activeDriver?.codeTemplates?.[def.id] || activeDriver?.codeTemplates?.default;
    const incs = packTpl?.includes || packTpl?.imports || (activeDriver ? [`#include <${activeDriver.entrypoint}>`] : (def.code?.includes || []));
    const libText = incs.length ? incs.join('\n') : noLibraryComment(def.id);

    const unified = buildUnifiedInfoSections({
      compKey: def.id,
      physicsGuide,
      fallbackElectricalText: physicsGuide.electrical,
      fallbackFacts,
      signalFlow,
      driverPack: activePack || null,
      activeDriver: activeDriver || null,
      driverL10n: driverL10n || null,
      legacyTips: [],
      libText,
      canCopyLib: incs.length > 0
    });

    const roleTitle = effective.friendlyName || def.name;
    const ideasHtml = effective.ideas.length
      ? `<div class="info-ideas">${effective.ideas.map((id) => `<span class="info-idea-chip">💡 ${escapeHtml(id)}</span>`).join('')}</div>`
      : '';
    const badgesHtml = [
      `<span class="badge ${badgeClass(def.interface)}">${escapeHtml(def.interface)}</span>`,
      def.i2cAddr ? `<span class="badge">I²C ${escapeHtml(def.i2cAddr)}</span>` : '',
      def.voltage ? `<span class="badge">${escapeHtml(def.voltage)}</span>` : '',
      `<span class="badge">~${def.currentMa || 0} mA</span>`,
      `<span class="badge">~${effectiveSram} B RAM</span>`
    ].filter(Boolean).join('');

    previewPane.innerHTML = `
      <div class="de-preview-head">
        <h2>${escapeHtml(roleTitle)}</h2>
        <div class="info-model-sub">${escapeHtml(def.name)} — ${escapeHtml(effective.subtitle || '')} · <strong>${escapeHtml(board.shortName)}</strong></div>
        <div class="info-badges-row" style="margin-top:6px">${badgesHtml}</div>
      </div>
      <div class="info-hero-grid">
        <div class="info-svg-stage">
          <img class="info-svg-preview" src="${resolveAssetUrl(def.svgFile)}" alt="${escapeHtml(roleTitle)}" />
        </div>
        <div class="info-hero-text">
          <h3>${escapeHtml(t('info.whatItDoes'))}</h3>
          <div class="info-doc-fragment info-hero-rich">${unified.heroIntroHtml || `<p>${escapeHtml(effective.summary)}</p>`}</div>
          ${ideasHtml}
        </div>
      </div>
      ${unified.electricalHtml}
      ${unified.factsAndFlowHtml}
      ${unified.pitfallsHtml}
      ${unified.librarySectionHtml}`;

    bindUnifiedInfoSectionEvents(previewPane, def.id, libText, unified.examplePlainCode);
  };

  const renderEditPane = (): Promise<void> => {
    const rawMd = getDraftMarkdown(curModuleId, curLocale);
    const parsed = parseModuleGuideMarkdown(rawMd, curModuleId, curLocale);

    if (editMode === 'raw') {
      editPane.innerHTML = `<div id="deValidationBox" class="de-status">Validating…</div><textarea id="deRawTextarea" class="de-raw-area" spellcheck="false">${escapeHtml(rawMd)}</textarea>`;
      const area = editPane.querySelector<HTMLTextAreaElement>('#deRawTextarea')!;
      area.addEventListener('input', () => {
        drafts.set(draftKey(curModuleId, curLocale), area.value);
        void renderPreview();
      });
    } else {
      editPane.innerHTML = `
        <div id="deValidationBox" class="de-status">Validating…</div>
        <div class="de-grid2">
          <div class="de-field"><label>friendlyName</label><input id="deFName" value="${escapeHtml(parsed.friendlyName || '')}" /></div>
          <div class="de-field"><label>subtitle</label><input id="deFSub" value="${escapeHtml(parsed.subtitle || '')}" /></div>
        </div>
        <div class="de-grid2">
          <div class="de-field"><label>docQuality</label><select id="deFQual"><option value="reviewed" ${parsed.docQuality !== 'draft' ? 'selected' : ''}>reviewed</option><option value="draft" ${parsed.docQuality === 'draft' ? 'selected' : ''}>draft</option></select></div>
          <div class="de-field"><label>flowDir</label><select id="deFDir"><option value="in" ${parsed.flowDir === 'in' ? 'selected' : ''}>in</option><option value="out" ${parsed.flowDir === 'out' ? 'selected' : ''}>out</option><option value="bi" ${parsed.flowDir === 'bi' ? 'selected' : ''}>bi</option></select></div>
        </div>
        <div class="de-field"><label>summary (1–2 sentences)</label><textarea id="deFSummary" rows="2">${escapeHtml(parsed.summary)}</textarea></div>
        <div class="de-grid2">
          <div class="de-field"><label>ideas (one per line)</label><textarea id="deFIdeas" rows="3">${escapeHtml(parsed.ideas.join('\n'))}</textarea></div>
          <div class="de-field"><label>flow steps (one per line)</label><textarea id="deFFlow" rows="3">${escapeHtml(parsed.flow.join('\n'))}</textarea></div>
        </div>
        <div class="de-field"><label>flowNote</label><input id="deFFlowNote" value="${escapeHtml(parsed.flowNote || '')}" /></div>
        <div class="de-field"><label>hardwarePitfalls (severity: text — critical | warning | tip)</label><textarea id="deFPitfalls" rows="3" class="de-mono">${escapeHtml(formatPitfallLines(parsed))}</textarea></div>
        <div class="de-field"><label>principle (Markdown body — supports ### headings, lists, **bold**, \`code\`)</label><textarea id="deFBody" rows="7" class="de-mono">${escapeHtml(parsed.principleMarkdown)}</textarea></div>
        <div class="de-grid2">
          <div class="de-field"><label>shortWarn (optional)</label><input id="deFShortWarn" value="${escapeHtml(parsed.shortWarn || '')}" /></div>
          <div class="de-field"><label>maxReason (optional)</label><input id="deFMaxReason" value="${escapeHtml(parsed.maxReason || '')}" /></div>
        </div>
        <div class="de-grid2">
          <div class="de-field"><label>protoNote (optional)</label><input id="deFProtoNote" value="${escapeHtml(parsed.protoNote || '')}" /></div>
          <div class="de-field"><label>howToConnect (optional)</label><input id="deFConnect" value="${escapeHtml(parsed.howToConnect || '')}" /></div>
        </div>`;

      const syncFromForm = (): void => {
        const val = (id: string) => (editPane.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`#${id}`)?.value ?? '').trim();
        const linesOf = (id: string) => val(id).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
        const serialized = serializeModuleGuideMarkdown({
          docQuality: (val('deFQual') as ModuleDocQuality) || 'reviewed',
          ...(curLocale !== 'en' && parsed.sourceHash ? { sourceHash: parsed.sourceHash } : {}),
          friendlyName: val('deFName') || undefined, subtitle: val('deFSub') || undefined,
          maxReason: val('deFMaxReason') || undefined, shortWarn: val('deFShortWarn') || undefined,
          protoNote: val('deFProtoNote') || undefined, howToConnect: val('deFConnect') || undefined,
          summary: val('deFSummary'), ideas: linesOf('deFIdeas'),
          flowDir: (val('deFDir') as SignalFlowDirection) || 'in', flow: linesOf('deFFlow'),
          flowNote: val('deFFlowNote') || undefined, hardwarePitfalls: parsePitfallLines(val('deFPitfalls')),
          principleMarkdown: editPane.querySelector<HTMLTextAreaElement>('#deFBody')?.value || ''
        });
        drafts.set(draftKey(curModuleId, curLocale), serialized);
        void renderPreview();
      };

      editPane.querySelectorAll('input,textarea,select').forEach((el) => {
        el.addEventListener('input', syncFromForm);
        el.addEventListener('change', syncFromForm);
      });
    }
    return renderPreview();
  };

  modSelect.addEventListener('change', () => { curModuleId = modSelect.value; void renderEditPane(); });
  boardSelect.addEventListener('change', () => { curBoardId = boardSelect.value; void renderPreview(); });
  overlay.querySelectorAll<HTMLButtonElement>('[data-de-loc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      curLocale = (btn.dataset.deLoc as (typeof SUPPORTED_LOCALES)[number]) || 'en';
      overlay.querySelectorAll('[data-de-loc]').forEach((b) => b.classList.toggle('active', b === btn));
      void renderEditPane();
    });
  });
  overlay.querySelectorAll<HTMLButtonElement>('[data-de-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      editMode = btn.dataset.deMode === 'raw' ? 'raw' : 'form';
      overlay.querySelectorAll('[data-de-mode]').forEach((b) => b.classList.toggle('active', b === btn));
      void renderEditPane();
    });
  });

  stampBtn.addEventListener('click', async () => {
    if (curLocale === 'en') return;
    const enHash = await computeSourceHash8(getDraftMarkdown(curModuleId, 'en'));
    if (!enHash) return;
    const parsed = parseModuleGuideMarkdown(getDraftMarkdown(curModuleId, curLocale), curModuleId, curLocale);
    drafts.set(draftKey(curModuleId, curLocale), serializeModuleGuideMarkdown({ ...parsed, sourceHash: enHash }));
    void renderEditPane();
  });

  overlay.querySelector('#deBtnApplyLive')?.addEventListener('click', () => {
    setRuntimeModuleGuideOverride(curModuleId, curLocale, getDraftMarkdown(curModuleId, curLocale));
    showToast(`Applied live preview override for ${curModuleId}/guide.${curLocale}.md`);
  });

  overlay.querySelector('#deBtnCopy')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(getDraftMarkdown(curModuleId, curLocale));
      showToast(`Copied ${curModuleId}/guide.${curLocale}.md`);
    } catch {
      showToast('Copy failed — use Download .md instead');
    }
  });

  overlay.querySelector('#deBtnDownload')?.addEventListener('click', () => {
    const blob = new Blob([getDraftMarkdown(curModuleId, curLocale)], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `guide.${curLocale}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Downloaded ${curModuleId}/guide.${curLocale}.md`);
  });

  saveDiskBtn.addEventListener('click', async () => {
    const raw = getDraftMarkdown(curModuleId, curLocale);
    const check = validateModuleGuideDoc(parseModuleGuideMarkdown(raw, curModuleId, curLocale), curLocale === 'en');
    if (!check.valid) { showToast(`Validation error: ${check.errors[0]}`); return; }
    try {
      const res = await fetch('/__kcomp-dev/doc-editor/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ moduleId: curModuleId, locale: curLocale, content: raw })
      });
      if (!res.ok) throw new Error((await res.text()) || `HTTP ${res.status}`);
      setRuntimeModuleGuideOverride(curModuleId, curLocale, raw);
      showToast(`Saved catalog/modules/${curModuleId}/guide.${curLocale}.md`);
    } catch (err) {
      canSaveToDisk = false;
      saveDiskBtn.classList.add('hidden');
      showToast(`Save failed (${err instanceof Error ? err.message : String(err)}) — use Download .md`);
    }
  });

  overlay.querySelector('#deBtnClose')?.addEventListener('click', () => overlay.classList.add('hidden'));
  void getExactModuleGuide(curModuleId, curLocale);
  await renderEditPane();
}
