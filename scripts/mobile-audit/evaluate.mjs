// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Mobile audit (#83): pure evaluation of probe data: thresholds, violations, report summary and report diff

export const THRESHOLDS = Object.freeze({
  /** WCAG 2.2 SC 2.5.8 (AA) minimum target size; M-D11 minimum under coarse pointers. */
  tapMin: 24,
  /** M-D11 size for primary controls under coarse pointers (reported, not enforced). */
  tapComfort: 44,
  /** iOS Safari zooms the page when a smaller form control gets focus (MF-13). */
  inputMinFont: 16,
  /** Two targets overlap when their intersection is at least this long on both axes. */
  overlapMinPx: 4,
  /** Rounding slack for overflow checks. */
  tolerancePx: 1,
  /** A target that shows by less than this is not hit-tested: the browser rounds point and edges to whole px each. */
  hitTestMinPx: 2,
  /** A target with less than this share of its box on screen (or scrollable into view) is unreachable. */
  reachableFraction: 0.5,
  /** A screenshot changed when a cell of its 32×32 luminance signature moved by at least this much (0–255). */
  screenshotDelta: 2
});

/** Report order of the violation kinds (most severe first). */
export const VIOLATION_KINDS = Object.freeze([
  'page-error', 'no-workspace-switch', 'page-overflow', 'overflow-x', 'cut-off', 'clipped', 'unreachable', 'overlap', 'tap-target', 'input-font'
]);

const round1 = (v) => Math.round(v * 10) / 10;
const area = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
// The probe rounds rect edges to 0.1 px; rounding the difference again keeps 87.6 − 63.6 at 24 (not 23.999…).
const width = (b) => round1(b[2] - b[0]);
const height = (b) => round1(b[3] - b[1]);
const center = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];

/** Share of the target's box that is on screen or can be scrolled into view (0–1, measured by the probe). */
export function visibleFraction(target) {
  return area(target.rect) > 0 ? target.fraction : 0;
}

/** `{ ok }` or `{ ok: false, reason: 'collapsed' | 'offscreen' | 'clipped' | 'covered', ... }`. */
export function reachability(target, T = THRESHOLDS) {
  if (area(target.rect) <= 0) return { ok: false, reason: 'collapsed', size: [round1(width(target.rect)), round1(height(target.rect))] };
  const fraction = visibleFraction(target);
  if (fraction < T.reachableFraction) {
    return { ok: false, reason: target.clippedBy === 'viewport' ? 'offscreen' : 'clipped', fraction: round1(fraction) };
  }
  const sliver = Math.min(width(target.screen), height(target.screen)) < T.hitTestMinPx;
  if (target.covered && !sliver) return { ok: false, reason: 'covered', by: target.covered };
  return { ok: true };
}

export function isUndersized(target, T = THRESHOLDS) {
  return width(target.rect) < T.tapMin || height(target.rect) < T.tapMin;
}

/** Ancestor targets (a button inside a clickable card) neither overlap nor crowd each other. */
function related(a, ia, b, ib) {
  return a.anc.includes(ib) || b.anc.includes(ia);
}

/** Inside the same scroller full boxes compare; across scrollers only what is on screen right now. */
function pairBoxes(a, b) {
  return a.scroller === b.scroller ? [a.rect, b.rect] : [a.screen, b.screen];
}

function circleHitsBox(c, r, b) {
  if (area(b) <= 0) return false;
  const dx = c[0] - Math.max(b[0], Math.min(c[0], b[2]));
  const dy = c[1] - Math.max(b[1], Math.min(c[1], b[3]));
  return dx * dx + dy * dy < r * r;
}

/**
 * WCAG 2.5.8 spacing exception: an undersized target passes when a 24 px circle centred on its box hits no other
 * target and no circle of another undersized target.
 */
export function passesSpacingException(i, targets, T = THRESHOLDS) {
  const t = targets[i];
  const c = center(t.rect);
  const r = T.tapMin / 2;
  for (let j = 0; j < targets.length; j++) {
    const o = targets[j];
    if (j === i || related(t, i, o, j)) continue;
    const [, ob] = pairBoxes(t, o);
    if (circleHitsBox(c, r, ob)) return false;
    if (isUndersized(o, T) && area(ob) > 0) {
      const oc = center(ob);
      if (Math.hypot(c[0] - oc[0], c[1] - oc[1]) < T.tapMin) return false;
    }
  }
  return true;
}

function overlapsOf(targets, ok, T) {
  const found = [];
  for (let i = 0; i < targets.length; i++) {
    if (!ok[i]) continue;
    for (let j = i + 1; j < targets.length; j++) {
      if (!ok[j] || related(targets[i], i, targets[j], j)) continue;
      const [a, b] = pairBoxes(targets[i], targets[j]);
      const ix = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
      const iy = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
      if (ix >= T.overlapMinPx && iy >= T.overlapMinPx) {
        const sel = [targets[i].sel, targets[j].sel].sort().join(' <> ');
        found.push({ kind: 'overlap', sel, px: [round1(ix), round1(iy)] });
      }
    }
  }
  return found;
}

/**
 * Turns one probe result into counts and violations.
 * `touch` enables the coarse-pointer rules (tap targets, input font size); `checkSwitch` requires a reachable
 * workspace switch (tablist entry or the topbar workspace button; that its sheet works shows in every mobile-shell scenario
 * of another workspace, which the driver opens through it).
 */
export function evaluateScenario(raw, { touch = false, checkSwitch = false, errors = [] } = {}, T = THRESHOLDS) {
  const targets = raw.targets;
  const reach = targets.map((t) => reachability(t, T));
  const ok = reach.map((r) => r.ok);
  const violations = [];

  for (const message of errors) violations.push({ kind: 'page-error', sel: null, message: String(message).slice(0, 300) });

  if (checkSwitch) {
    const entries = [...raw.switch.tablist, raw.switch.button].filter(Boolean);
    if (!entries.some((t) => reachability(t, T).ok)) violations.push({ kind: 'no-workspace-switch', sel: null });
  }

  const vw = raw.viewport.w;
  if (raw.page.scrollWidth > vw + T.tolerancePx) {
    violations.push({ kind: 'page-overflow', sel: null, px: round1(raw.page.scrollWidth - vw) });
  }
  if (raw.extent.right > vw + T.tolerancePx) {
    violations.push({ kind: 'overflow-x', sel: raw.extent.rightSel, px: round1(raw.extent.right - vw), side: 'right' });
  }
  if (raw.extent.left < -T.tolerancePx) {
    violations.push({ kind: 'overflow-x', sel: raw.extent.leftSel, px: round1(-raw.extent.left), side: 'left' });
  }

  for (const b of raw.regionBoxes || []) {
    const cut = Object.entries(b.hidden).filter(([, px]) => px > T.tolerancePx);
    if (cut.length) violations.push({ kind: 'cut-off', sel: b.sel, px: Math.max(...cut.map(([, px]) => px)), sides: Object.fromEntries(cut) });
  }

  const hiddenPerContainer = new Map();
  targets.forEach((t, i) => {
    if (!ok[i] && reach[i].reason === 'clipped' && typeof t.clippedBy === 'number') {
      hiddenPerContainer.set(t.clippedBy, (hiddenPerContainer.get(t.clippedBy) || 0) + 1);
    }
  });
  for (const [idx, hidden] of hiddenPerContainer) {
    const c = raw.containers[idx];
    if (!c || c.canvas) continue;
    violations.push({ kind: 'clipped', sel: c.sel, px: Math.max(c.overflowX, c.overflowY), overflowX: c.overflowX, overflowY: c.overflowY, targets: hidden });
  }

  targets.forEach((t, i) => {
    if (ok[i]) return;
    const { ok: _ok, ...why } = reach[i];
    violations.push({ kind: 'unreachable', sel: t.sel, label: t.label, ...why });
  });
  // Covered targets still take part: the covering pair is the finding (e.g. project name under the preset select).
  const laidOut = reach.map((r) => r.ok || r.reason === 'covered');
  violations.push(...overlapsOf(targets, laidOut, T));

  // below24 / below44 count what is on screen right now (as in the §3 analysis); violations cover every reachable target.
  let below24 = 0;
  let below44 = 0;
  let inputsBelow16 = 0;
  targets.forEach((t, i) => {
    if (!ok[i]) return;
    const minSide = Math.min(width(t.rect), height(t.rect));
    if (area(t.screen) > 0 && minSide < T.tapMin) below24++;
    if (area(t.screen) > 0 && minSide < T.tapComfort) below44++;
    if (t.font !== null && t.font < T.inputMinFont) {
      inputsBelow16++;
      if (touch) violations.push({ kind: 'input-font', sel: t.sel, label: t.label, px: t.font });
    }
    if (touch && !t.inline && isUndersized(t, T) && !passesSpacingException(i, targets, T)) {
      violations.push({ kind: 'tap-target', sel: t.sel, label: t.label, size: [round1(width(t.rect)), round1(height(t.rect))] });
    }
  });

  // Ordinal (not locale) order keeps reports identical across platforms.
  const ordinal = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
  violations.sort((a, b) => VIOLATION_KINDS.indexOf(a.kind) - VIOLATION_KINDS.indexOf(b.kind) || ordinal(String(a.sel), String(b.sel)));
  const clipped = violations.filter((v) => v.kind === 'clipped');
  return {
    counts: {
      targets: targets.length,
      reachable: ok.filter(Boolean).length,
      unreachable: ok.length - ok.filter(Boolean).length,
      overlaps: violations.filter((v) => v.kind === 'overlap').length,
      below24,
      below44,
      tapTargets: violations.filter((v) => v.kind === 'tap-target').length,
      inputsBelow16,
      clippedMaxPx: clipped.reduce((m, v) => Math.max(m, v.px), 0),
      hiddenOverflowMaxPx: (raw.clips || []).reduce((m, c) => Math.max(m, c.x, c.y), 0),
      overflowXPx: round1(Math.max(0, raw.extent.right - vw, -raw.extent.left)),
      truncated: raw.truncated.length
    },
    violations
  };
}

export function summarize(scenarios) {
  const byKind = {};
  for (const s of scenarios) for (const v of s.violations) byKind[v.kind] = (byKind[v.kind] || 0) + 1;
  return {
    scenarios: scenarios.length,
    skipped: scenarios.filter((s) => s.skipped).length,
    failing: scenarios.filter((s) => s.violations.length).length,
    violations: scenarios.reduce((n, s) => n + s.violations.length, 0),
    byKind
  };
}

/** Largest per-cell luminance difference of two screenshot signatures, or null when they cannot be compared. */
export function signatureDistance(a, b) {
  if (!a || !b || a.length !== b.length) return null;
  let max = 0;
  for (let i = 0; i < a.length; i += 2) max = Math.max(max, Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)));
  return max;
}

/** Stable identity of a violation across runs (screen positions and pixel amounts may change). */
export function violationKey(v) {
  return `${v.kind}|${v.sel ?? v.message ?? ''}`;
}

const tally = (violations) => {
  const m = new Map();
  for (const v of violations) m.set(violationKey(v), (m.get(violationKey(v)) || 0) + 1);
  return m;
};

function flatMetrics(s) {
  const out = { ...s.counts };
  for (const [name, m] of Object.entries(s.metrics || {})) {
    out[`${name}.w`] = m ? m.w : null;
    out[`${name}.h`] = m ? m.h : null;
  }
  return out;
}

/**
 * Compares a run with a baseline report: new violations (regressions), resolved ones (fixed),
 * changed counts / element sizes / screenshots, and scenarios only one side has. A scenario the baseline lacks counts as
 * having no known violations, and a skipped scenario (nothing measured) never counts as fixed.
 */
export function diffReports(base, cur, T = THRESHOLDS) {
  const baseById = new Map(base.scenarios.map((s) => [s.id, s]));
  const curIds = new Set(cur.scenarios.map((s) => s.id));
  const diff = { regressions: [], fixed: [], changed: [], unmatched: [], removed: [] };
  for (const s of cur.scenarios) {
    const b = baseById.get(s.id) || { violations: [] };
    if (!baseById.has(s.id)) diff.unmatched.push(s.id);
    const before = tally(b.violations);
    const after = tally(s.violations);
    const seen = new Map();
    for (const v of s.violations) {
      const k = violationKey(v);
      seen.set(k, (seen.get(k) || 0) + 1);
      if (seen.get(k) > (before.get(k) || 0)) diff.regressions.push({ id: s.id, ...v });
    }
    const gone = new Map();
    for (const v of s.skipped ? [] : b.violations) {
      const k = violationKey(v);
      gone.set(k, (gone.get(k) || 0) + 1);
      if (gone.get(k) > (after.get(k) || 0)) diff.fixed.push({ id: s.id, ...v });
    }
    const fb = flatMetrics(b);
    for (const [metric, to] of Object.entries(flatMetrics(s))) {
      const from = fb[metric];
      if (from !== undefined && from !== to && !(typeof from === 'number' && typeof to === 'number' && Math.abs(from - to) < 0.5)) {
        diff.changed.push({ id: s.id, metric, from, to });
      }
    }
    // Anti-aliasing and live status dots change a few pixels between identical runs: compare signatures, never
    // bytes (a hash differs on every run). Without a signature on both sides the screenshots are not compared.
    const delta = signatureDistance(b.screenshot?.signature, s.screenshot?.signature);
    if (delta !== null && delta >= T.screenshotDelta) {
      diff.changed.push({ id: s.id, metric: 'screenshot', from: b.screenshot.file, to: s.screenshot.file, delta });
    }
  }
  for (const b of base.scenarios) if (!curIds.has(b.id)) diff.removed.push(b.id);
  return diff;
}

/**
 * `--strict`: any violation fails; with a baseline only regressions fail. With the list of known violations
 * (`known`, #122) a fixed entry fails too until it is removed. A skipped scenario always fails.
 */
export function auditExitCode(report, { strict = false, diff = null, known = false } = {}) {
  if (!strict) return 0;
  if (report.summary.skipped) return 1;
  if (diff) return diff.regressions.length || (known && diff.fixed.length) ? 1 : 0;
  return report.summary.violations ? 1 : 0;
}

export function describeViolation(v) {
  const bits = [v.sel || v.message || ''];
  if (v.reason) bits.push(`(${v.reason}${v.by ? ` by ${v.by}` : ''})`);
  if (v.px !== undefined) bits.push(Array.isArray(v.px) ? `${v.px[0]}×${v.px[1]} px` : `${v.px} px`);
  if (v.size) bits.push(`${v.size[0]}×${v.size[1]} px`);
  if (v.targets) bits.push(`${v.targets} control(s) hidden`);
  return bits.filter(Boolean).join(' ');
}

export function formatScenarioLine(s) {
  if (s.skipped) return `SKIP ${s.id.padEnd(30)} ${s.skipped}`;
  const byKind = {};
  for (const v of s.violations) byKind[v.kind] = (byKind[v.kind] || 0) + 1;
  const kinds = VIOLATION_KINDS.filter((k) => byKind[k]).map((k) => `${k} ${byKind[k]}`);
  const sizes = Object.entries(s.metrics || {}).filter(([, m]) => m).map(([n, m]) => `${n} ${Math.round(m.w)}×${Math.round(m.h)}`);
  const tail = [`<24px ${s.counts.below24}`, ...sizes].join(' · ');
  return `${kinds.length ? 'FAIL' : 'PASS'} ${s.id.padEnd(30)} ${kinds.join(', ') || 'no violations'}  [${tail}]`;
}

export function formatSummary(summary) {
  const { scenarios, skipped, failing, violations, byKind } = summary;
  const kinds = VIOLATION_KINDS.filter((k) => byKind[k]).map((k) => `${k} ${byKind[k]}`).join(', ');
  return `${scenarios} scenario(s), ${skipped ? `${skipped} skipped, ` : ''}${failing} with violations, ${violations} violation(s)${kinds ? `: ${kinds}` : ''}`;
}

export function formatReport(report) {
  return [...report.scenarios.map(formatScenarioLine), '', formatSummary(report.summary)].join('\n');
}

/** `knownFile`: the baseline was the list of known violations, so fixed entries have to leave that file (all are named). */
export function formatDiff(diff, { knownFile = null, limit = knownFile ? Infinity : 40 } = {}) {
  const list = (title, items) => {
    if (!items.length) return [`${title}: none`];
    const shown = items.slice(0, limit).map((v) => `  ${v.id}  ${v.kind}  ${describeViolation(v)}`);
    if (items.length > limit) shown.push(`  … ${items.length - limit} more (see report.json)`);
    return [`${title} (${items.length}):`, ...shown];
  };
  const lines = [
    ...list('Regressions', diff.regressions),
    ...list(knownFile && diff.fixed.length ? `Fixed, remove from ${knownFile}` : 'Fixed', diff.fixed)
  ];
  const shots = diff.changed.filter((c) => c.metric === 'screenshot').map((c) => c.id);
  const metrics = diff.changed.filter((c) => c.metric !== 'screenshot');
  if (metrics.length) {
    lines.push(`Changed metrics (${metrics.length}):`, ...metrics.slice(0, limit).map((c) => `  ${c.id}  ${c.metric}: ${c.from} → ${c.to}`));
  }
  if (shots.length) lines.push(`Changed screenshots (${shots.length}): ${shots.join(', ')}`);
  if (diff.unmatched.length) lines.push(`Not in baseline (no known violations): ${diff.unmatched.join(', ')}`);
  return lines.join('\n');
}

