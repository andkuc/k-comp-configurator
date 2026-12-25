// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Mobile audit (#83): drives one page through a scenario group (emulation, seeded storage, lab preset, views)
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { evaluateScenario } from './evaluate.mjs';
import { pngSignature } from './png.mjs';
import { probePage } from './probe.mjs';

const js = (value) => JSON.stringify(value);

/** Runs before the app on every new document: a fresh, deterministic origin state per page load. */
export function seedScript({ lang = 'en', theme = 'dark' } = {}) {
  return `(() => { try {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem('kcomp_settings_v1', ${js(JSON.stringify({ basePreset: 'professional' }))});
  localStorage.setItem('kcomp_lang', ${js(lang)});
  localStorage.setItem('kcomp_theme', ${js(theme)});
} catch (_) {} })();`;
}

async function waitFor(page, expression, timeoutMs, what = expression) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await page.evaluate(`Boolean(${expression})`).catch(() => false)) return;
    if (Date.now() > deadline) throw new Error(`timed out after ${timeoutMs} ms waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 120));
  }
}

const visibleExpr = (sel) => `Array.from(document.querySelectorAll(${js(sel)})).some((e) => e.checkVisibility())`;

async function click(page, sel) {
  await page.evaluate(`(() => {
    const all = Array.from(document.querySelectorAll(${js(sel)}));
    const el = all.find((e) => e.checkVisibility()) || all[0];
    if (!el) throw new Error('no element matches ' + ${js(sel)});
    el.click();
    return true;
  })()`);
}

/** Longer than the double-tap time of the app, so taps count one by one. */
const TAP_PAUSE_MS = 350;

/** A real finger on a spot where the element is on top (canvas elements cover each other). */
async function tap(page, sel, times = 1) {
  for (let i = 0; i < times; i++) {
    const at = await page.evaluate(`(() => {
      const all = Array.from(document.querySelectorAll(${js(sel)})).filter((e) => e.checkVisibility());
      if (!all.length) throw new Error('no visible element matches ' + ${js(sel)});
      if (!(all[0] instanceof SVGElement)) all[0].scrollIntoView({ block: 'nearest' });
      const steps = [0.5, 0.35, 0.65, 0.2, 0.8];
      for (const el of all) {
        const r = el.getBoundingClientRect();
        for (const fy of steps) for (const fx of steps) {
          const p = { x: Math.round(r.x + r.width * fx), y: Math.round(r.y + r.height * fy) };
          const hit = document.elementFromPoint(p.x, p.y);
          if (hit && (el === hit || el.contains(hit))) return p;
        }
      }
      throw new Error('covered or off screen: ' + ${js(sel)});
    })()`);
    await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await new Promise((r) => setTimeout(r, TAP_PAUSE_MS));
  }
}

/** Two frames plus a short pause (transitions run 10× faster), then wait for a toast to go away. */
async function settle(page) {
  await page.evaluate('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 300))))');
  await waitFor(page, `!document.querySelector('#statusToast') || document.querySelector('#statusToast').classList.contains('hidden')`, 8000, 'the status toast to hide')
    .catch(() => {});
}

/**
 * Comparable screenshots (report diff): finite animations jump to their end, endless ones (pulsing dots) to frame 0,
 * and the text caret is hidden. Runs after the probe, so it never affects the measurements.
 */
async function freezeForScreenshot(page) {
  await page.evaluate(`(() => {
    for (const a of document.getAnimations()) {
      try {
        if (a.effect && a.effect.getComputedTiming().endTime === Infinity) { a.pause(); a.currentTime = 0; } else { a.finish(); }
      } catch (_) {}
    }
    if (!document.getElementById('kcompAuditNoCaret')) {
      const style = document.createElement('style');
      style.id = 'kcompAuditNoCaret';
      style.textContent = '* { caret-color: transparent !important; }';
      document.head.appendChild(style);
    }
    return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))));
  })()`);
}

/** Switches the way a user of the layout does: workspace button and sheet on compact widths (#91), else the tablist (#92). */
async function activateWorkspace(page, id, layout) {
  const current = await page.evaluate('document.body.dataset.workspace || "hardware"');
  if (current === id) return;
  if (layout === 'compact') {
    await click(page, '#btnWorkspaceMenu');
    await click(page, `.sheet [data-mws-id="${id}"]`);
  } else {
    await click(page, `#workspaceSwitchSlot [data-ws-id="${id}"]`);
  }
  await waitFor(page, `document.body.dataset.workspace === ${js(id)}`, 15000, `workspace ${id}`);
}

/** Emulates the size, seeds storage, loads the app and the lab preset once per group. */
export async function prepareGroup(page, group, { url, preset }) {
  const { size, lang, theme } = group;
  await page.send('Emulation.setDeviceMetricsOverride', {
    width: size.width, height: size.height, deviceScaleFactor: 1, mobile: size.mobile,
    screenWidth: size.width, screenHeight: size.height
  });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: size.touch, maxTouchPoints: size.touch ? 5 : 1 });
  if (page.seedId) await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: page.seedId });
  page.seedId = (await page.send('Page.addScriptToEvaluateOnNewDocument', { source: seedScript({ lang, theme }) })).identifier;
  await page.navigate(url);
  await waitFor(page, `document.querySelectorAll('#catalogList .cat-item').length > 0`, 30000, 'the module catalog');
  if (preset) {
    await page.evaluate(`(() => {
      const sel = document.getElementById('presetSelect');
      if (!sel || !Array.from(sel.options).some((o) => o.value === ${js(preset)})) throw new Error('unknown lab preset ' + ${js(preset)});
      sel.value = ${js(preset)};
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await waitFor(page, `document.querySelectorAll('#componentsLayer > *').length > 0`, 15000, `preset ${preset}`);
  }
  await settle(page);
}

/** Opens the view, measures it, takes the screenshot and closes it again. */
export async function runScenario(page, scenario, { screenshotDir = null, errors = [] } = {}) {
  const { view, size, layout } = scenario;
  const base = { id: scenario.id, size: size.id, view: view.id, lang: scenario.lang, theme: scenario.theme, layout, touch: size.touch };
  const errorsBefore = errors.length;
  try {
    await activateWorkspace(page, view.workspace || 'hardware', layout);
    if (layout !== 'expanded' && view.mobileView) await click(page, `.mnav-btn[data-section="${view.mobileView}"]`);
    for (const sel of [view.open ?? []].flat()) await click(page, sel);
    if (view.tap) await tap(page, view.tap, view.taps);
    if (view.ready) await waitFor(page, visibleExpr(view.ready), 20000, view.ready);
    await settle(page);
    const spec = { region: view.region, canvas: view.canvas || [], metrics: view.metrics || {} };
    const raw = await page.evaluate(`(${probePage.toString()})(${js(spec)})`);
    let screenshot = null;
    if (screenshotDir) {
      await freezeForScreenshot(page);
      const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
      const png = Buffer.from(data, 'base64');
      const file = `${scenario.id.replace(/[^a-z0-9.-]+/gi, '_')}.png`;
      writeFileSync(join(screenshotDir, file), png);
      screenshot = { file: `screenshots/${file}`, sha256: createHash('sha256').update(png).digest('hex'), signature: pngSignature(png) };
    }
    const pageErrors = errors.slice(errorsBefore);
    const { counts, violations } = evaluateScenario(raw, { touch: size.touch, checkSwitch: Boolean(view.checkSwitch), errors: pageErrors });
    return { ...base, viewport: raw.viewport, media: raw.media, metrics: raw.metrics, counts, violations, clips: raw.clips, truncated: raw.truncated, screenshot };
  } catch (err) {
    const message = `scenario setup failed: ${err.message}`;
    return { ...base, skipped: message, counts: {}, violations: [{ kind: 'page-error', sel: null, message }], screenshot: null };
  } finally {
    if (view.close) {
      const open = view.closeWhen ? await page.evaluate(`Boolean(document.querySelector(${js(view.closeWhen)}))`).catch(() => false) : true;
      if (open) await click(page, view.close).catch(() => {});
    }
  }
}
