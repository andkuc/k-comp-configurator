// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Hardware UI mockup (parked, docs/HARDWARE_UI_CONCEPT.md §13): renders fixed states of the artboard to static HTML
// and PNG in a local Chrome or Edge and reports elements outside or clipped in the panel.
// Usage: node docs/mockups/hardware-ui/tools/render-static.mjs [Main.dc.html] [outDir] [scenario,...]
// Default outDir: mobile-audit-report/hardware-ui-mockup/ (git-ignored).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { findChrome, launchChrome } from '../../../../scripts/browser/chrome.mjs';
import { CdpPage } from '../../../../scripts/browser/page.mjs';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const [SRC = fileURLToPath(new URL('../Main.dc.html', import.meta.url)), OUT = join(ROOT, 'mobile-audit-report', 'hardware-ui-mockup'), ONLY] = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });
const src = readFileSync(SRC, 'utf8');
const script = src.match(/<script type="text\/x-dc" data-dc-script[^>]*>([\s\S]*?)<\/script>/)[1];
const xdc = src.match(/<x-dc>([\s\S]*?)<\/x-dc>/)[1];
const css = xdc.match(/<style>([\s\S]*?)<\/style>/)[1];
const tpl = xdc.replace(/<helmet>[\s\S]*?<\/helmet>/, '');

class DCLogic { constructor() { this.props = {}; this.state = undefined; } setState(o) { this.state = Object.assign({}, this.state || {}, o); } }
const Component = new Function('DCLogic', script + '\nreturn Component;')(DCLogic);

const VOID = new Set(['meta', 'input', 'br', 'img', 'link', 'hr']);
function parse(html) {
  const root = { tag: '#root', attrs: {}, kids: [] }, stack = [root];
  const re = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s=>]+(?:="[^"]*")?)*)\s*>|([^<]+)/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[1]) stack.pop();
    else if (m[2]) {
      const attrs = {}; const ar = /([^\s=>]+)(?:="([^"]*)")?/g; let a;
      while ((a = ar.exec(m[3] || ''))) attrs[a[1]] = a[2] === undefined ? true : a[2];
      const node = { tag: m[2], attrs, kids: [] }; stack[stack.length - 1].kids.push(node);
      if (!VOID.has(m[2].toLowerCase())) stack.push(node);
    } else if (m[4]) stack[stack.length - 1].kids.push({ text: m[4] });
  }
  return root;
}
const tree = parse(tpl);
function resolve(p, scope) {
  const parts = p.trim().split('.');
  if (parts[0] === 'true') return true; if (parts[0] === 'false') return false; if (/^-?\d/.test(parts[0])) return Number(parts[0]);
  let v = scope[parts[0]];
  for (const k of parts.slice(1)) v = v == null ? undefined : v[k];
  return v;
}
const escT = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const escA = (s) => escT(s).replace(/"/g, '&quot;');
const H = /\{\{([^}]*)\}\}/g;
function emit(node, scope) {
  if (node.text !== undefined) return node.text.replace(H, (_, h) => escT(resolve(h, scope)));
  const kids = (sc) => node.kids.map((k) => emit(k, sc)).join('');
  if (node.tag === '#root') return kids(scope);
  if (node.tag === 'sc-for') return resolve(node.attrs.list.replace(/[{}]/g, ''), scope).map((it) => kids(Object.assign({}, scope, { [node.attrs.as]: it }))).join('');
  if (node.tag === 'sc-if') return resolve(node.attrs.value.replace(/[{}]/g, ''), scope) ? kids(scope) : '';
  let attrs = '';
  for (const [k, v] of Object.entries(node.attrs)) {
    if (/^on[A-Z]/.test(k)) continue;
    if (v === true) { attrs += ' ' + k; continue; }
    const one = v.trim().match(/^\{\{([^}]*)\}\}$/);
    if (one && k === 'checked') { if (resolve(one[1], scope)) attrs += ' checked'; continue; }
    attrs += ' ' + k + '="' + v.replace(H, (_, h) => escA(resolve(h, scope))) + '"';
  }
  return '<' + node.tag + attrs + '>' + (VOID.has(node.tag) ? '' : kids(scope) + '</' + node.tag + '>');
}

const pid = (q) => q.id.replace('~', '');
const scenarios = {
  'b-modules': [],
  'b-bmp-detail': [(x) => x.groups[0].rows[0].pick(), (x) => x.d.rows[0].toggle(), (x) => x.d.rows[1].toggle(), (x) => x.d.settings[1].toggleWhy()],
  'b-ds-picker-beg': [(x) => x.setBeg(), (x) => x.groups.find((g) => g.title.startsWith('Digital')).rows[0].pick(), (x) => x.togglePicker()],
  'b-ds-picker-pro': [(x) => x.setPro(), (x) => x.groups.find((g) => g.title.startsWith('Digital')).rows[0].pick(), (x) => x.togglePicker(), (x) => x.pk.free.find((q) => pid(q) === 'D12').enter()],
  'b-conflict-pill': [(x) => x.groups.find((g) => g.title.startsWith('Digital')).rows[0].pick(), (x) => x.togglePicker(), (x) => x.pk.free.find((q) => pid(q) === 'D5').pick(),
    (x) => x.strip.find((q) => q.label === 'Rote LED').toggle()],
  'b-board-pro': [(x) => x.setPro(), (x) => x.subTabs[1].go(), (x) => x.res.find((r) => r.title === '5-V-Strom').toggleMore(), (x) => x.dipRoles[3].enter()],
  'b-checks': [(x) => x.subTabs[2].go(), (x) => x.preItems[0].toggle(), (x) => x.groups && x.preItems[1].toggle()],
  'a-board-int': [(x) => x.setTvA(), (x) => x.tabs[1].go(), (x) => x.toggleAllPins(), (x) => x.groups[0].rows[0].pick()],
  'b-oled-detail': [(x) => x.groups[0].rows[2].pick(), (x) => x.d.settings[0].toggleWhy()],
  'b-ready': [(x) => x.subTabs[2].go(), (x) => x.preItems[0].toggle(), (x) => x.preItems[1].toggle(), (x) => x.preItems[2].toggle()]
};

const chrome = await launchChrome(findChrome(null));
const page = await CdpPage.open(chrome.port);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false, screenWidth: 1440, screenHeight: 900 });
  for (const [name, steps] of Object.entries(scenarios)) {
    if (ONLY && !ONLY.split(',').includes(name)) continue;
    const c = new Component(); c.props = { level: 'intermediate' };
    let v = c.renderVals();
    for (const fn of steps) { fn(v); v = c.renderVals(); }
    const html = '<!doctype html><html lang="de"><head><meta charset="utf-8"><style>' + css + '</style></head><body>' + emit(tree, v) + '</body></html>';
    const file = join(OUT, name + '.html');
    writeFileSync(file, html);
    await page.navigate(pathToFileURL(file).href);
    await sleep(400);
    const report = await page.evaluate(`(() => {
      const out = [];
      const panel = document.querySelector('.panel'), pr = panel.getBoundingClientRect();
      document.querySelectorAll('.panel *').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (!r.width) return;
        if (r.right > pr.right + 0.5 || r.left < pr.left - 0.5) out.push('outside ' + el.tagName.toLowerCase() + '.' + String(el.className.baseVal ?? el.className).split(' ')[0] + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
        const cs = getComputedStyle(el);
        if (el.scrollWidth > el.clientWidth + 1 && cs.overflowX !== 'visible' && !el.matches('.ap-t')) out.push('clipX ' + el.tagName.toLowerCase() + '.' + String(el.className).split(' ')[0]);
      });
      const sc = document.querySelector('.stagecol'), pb = document.querySelector('.pbody'), tabs = document.querySelector('.tabs');
      const pill = document.querySelector('.alertpill');
      out.push('stagecol ' + sc.scrollHeight + '/' + sc.clientHeight + ' · pbody ' + pb.scrollHeight + '/' + pb.clientHeight + ' x' + pb.scrollWidth + '/' + pb.clientWidth
        + ' · tabs ' + tabs.scrollWidth + '/' + tabs.clientWidth + ' · demo h' + Math.round(document.querySelector('.demo').getBoundingClientRect().height)
        + ' · board ' + Math.round(document.querySelector('.boardwrap').getBoundingClientRect().width) + (pill ? ' · pill ' + Math.round(pill.getBoundingClientRect().width) + ' text ' + pill.querySelector('.ap-t').scrollWidth + '/' + pill.querySelector('.ap-t').clientWidth : ''));
      return out.join('\\n');
    })()`);
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(OUT, name + '.png'), Buffer.from(data, 'base64'));
    console.log('== ' + name + '\n' + report);
  }
} catch (e) {
  console.error('ERR', e && e.stack || e);
  process.exitCode = 1;
} finally {
  page.close();
  await chrome.close().catch(() => {});
}
console.log('Output: ' + OUT);
