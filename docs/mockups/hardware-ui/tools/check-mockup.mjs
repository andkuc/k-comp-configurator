// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Hardware UI mockup (parked, docs/HARDWARE_UI_CONCEPT.md §13): offline check of the artboard. Runs renderVals()
// with a stub DCLogic, resolves every template hole and walks a scripted click path with assertions. Node built-ins only.
// Usage: node docs/mockups/hardware-ui/tools/check-mockup.mjs [path/to/Main.dc.html]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = readFileSync(process.argv[2] || fileURLToPath(new URL('../Main.dc.html', import.meta.url)), 'utf8');
const script = src.match(/<script type="text\/x-dc" data-dc-script[^>]*>([\s\S]*?)<\/script>/)[1];
const tpl = src.match(/<x-dc>([\s\S]*?)<\/x-dc>/)[1].replace(/<helmet>[\s\S]*?<\/helmet>/, '');
const propsAttr = src.match(/data-props='([^']*)'/)[1];
JSON.parse(propsAttr.replace(/&amp;/g, '&').replace(/&#39;/g, "'"));

class DCLogic { constructor() { this.props = {}; this.state = undefined; } setState(o) { this.state = Object.assign({}, this.state || {}, o); } }
const Component = new Function('DCLogic', script + '\nreturn Component;')(DCLogic);

// Tiny template tree
const VOID = new Set(['meta', 'input', 'br', 'img', 'link', 'hr']);
function parse(html) {
  const root = { tag: '#root', attrs: {}, kids: [] }, stack = [root];
  const re = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s=>]+(?:="[^"]*")?)*)\s*>|([^<]+)/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[1]) { const top = stack.pop(); if (top.tag !== m[1]) throw new Error('close mismatch: </' + m[1] + '> vs <' + top.tag + '>'); }
    else if (m[2]) {
      const attrs = {}; const ar = /([^\s=>]+)(?:="([^"]*)")?/g; let a;
      while ((a = ar.exec(m[3] || ''))) attrs[a[1]] = a[2] === undefined ? true : a[2];
      const node = { tag: m[2], attrs, kids: [] }; stack[stack.length - 1].kids.push(node);
      if (!VOID.has(m[2].toLowerCase())) stack.push(node);
    } else if (m[4] && m[4].trim()) stack[stack.length - 1].kids.push({ text: m[4] });
  }
  if (stack.length !== 1) throw new Error('unclosed: ' + stack.map((n) => n.tag).join('>'));
  return root;
}
const tree = parse(tpl);
const problems = new Set();
function resolve(p, scope) {
  const parts = p.trim().split('.');
  if (parts[0] === 'true') return true; if (parts[0] === 'false') return false; if (/^-?\d/.test(parts[0])) return Number(parts[0]);
  if (!(parts[0] in scope)) return { __missing: p };
  let v = scope[parts[0]];
  for (const k of parts.slice(1)) { if (v == null || !(k in Object(v))) return { __missing: p }; v = v[k]; }
  return v;
}
const holes = (s) => [...String(s).matchAll(/\{\{([^}]*)\}\}/g)].map((x) => x[1]);
let textOut = [];
function walk(node, scope, where) {
  if (node.text !== undefined) { let t = node.text; for (const h of holes(node.text)) { const v = resolve(h, scope); if (v && v.__missing) problems.add(where + ': ' + h); else if (v === undefined || (typeof v === 'object' && v !== null)) problems.add(where + ' text not printable: ' + h); t = t.replace('{{' + h + '}}', String(v)); } textOut.push(t.trim()); return; }
  for (const [k, v] of Object.entries(node.attrs)) {
    if (typeof v !== 'string') continue;
    for (const h of holes(v)) {
      const r = resolve(h, scope);
      if (r && r.__missing) problems.add(node.tag + '[' + k + ']: ' + h);
      else if (/^on[A-Z]/.test(k) && typeof r !== 'function') problems.add(node.tag + '[' + k + '] not a function: ' + h);
      else if (r === undefined || (typeof r === 'number' && Number.isNaN(r))) problems.add(node.tag + '[' + k + '] undefined/NaN: ' + h);
      else if ((k === 'checked' || k.startsWith('aria-pressed') || k.startsWith('aria-expanded') || k.startsWith('aria-selected')) && typeof r !== 'boolean') problems.add(node.tag + '[' + k + '] not boolean: ' + h);
    }
  }
  if (node.tag === 'sc-for') {
    const list = resolve(node.attrs.list.replace(/[{}]/g, ''), scope);
    if (!Array.isArray(list)) { problems.add('sc-for list not array: ' + node.attrs.list); return; }
    list.forEach((item, i) => node.kids.forEach((k) => walk(k, Object.assign({}, scope, { [node.attrs.as]: item, $index: i }), node.attrs.as)));
    return;
  }
  if (node.tag === 'sc-if') {
    const v = resolve(node.attrs.value.replace(/[{}]/g, ''), scope);
    if (v && v.__missing) { problems.add('sc-if missing: ' + node.attrs.value); return; }
    if (typeof v !== 'boolean') problems.add('sc-if non-boolean (' + typeof v + '): ' + node.attrs.value);
    if (!v) return;
  }
  node.kids.forEach((k) => walk(k, scope, where));
}

const c = new Component(); c.props = { level: 'intermediate' };
const render = () => { const vals = c.renderVals(); textOut = []; walk(tree, vals, 'root'); return vals; };
const allTabs = (x) => x.tabs.concat(x.subTabs);
const tabGo = (x, key) => { const t = allTabs(x).find((q) => q.key === key); if (!t) throw new Error('no tab ' + key); t.go(); };
const badges = (x) => allTabs(x).map((t) => t.label + (t.hasBadge ? ':' + t.badge : '')).join(',');
const pid = (q) => q.id.replace('~', '');
const must = (cond, msg) => { if (!cond) problems.add('ASSERT: ' + msg); };
let v = render();
console.log('init'.padEnd(26), `ma=${v.ma} sram=${v.sramPct}% tabs=${badges(v)} chip=${v.chip.text} groups=${v.groups.map((g) => g.title + '(' + g.rows.length + ')').join(',')} pre=${v.preItems.length} ready=${v.readyText}`);
must(v.ma === 227 && v.sramPct === 67, 'initial totals 227 mA / 67 %');
must(v.tabs.length === 2 && v.subTabs.length === 3 && v.showSub, 'variant b by default');
must(allTabs(v).find((t) => t.key === 'board').badge === '10', 'board badge numeric 10');
const steps = [
  ['select BMP280', (x) => x.groups[0].rows[0].pick()],
  ['tick VCC', (x) => x.d.rows[0].toggle()],
  ['tick GND', (x) => x.d.rows[1].toggle(), (x) => must(x.d.prog === '2/4 gesteckt' && /2\/4 gesteckt/.test(x.groups[0].rows[0].sub), 'prog 2/4')],
  ['why addr', (x) => x.d.settings[1].toggleWhy()],
  ['addr 0x77', (x) => x.d.settings[1].opts[1].pick(), (x) => must(x.d.prog === '2/5 gesteckt', 'SDO row adds a wire')],
  ['level pro', (x) => x.setPro()],
  ['rail 3V3 (unticks VCC)', (x) => x.d.settings[0].opts[1].pick(), (x) => must(x.d.prog === '1/5 gesteckt', 'rail change unticks VCC')],
  ['info', (x) => x.toggleInfo()],
  ['labelAll', (x) => x.toggleLabels(), (x) => must(x.flags.length > 0 && x.flags.every((f) => f.cls === 'mini'), 'compact label-all badges')],
  ['step next', (x) => x.step.next(), (x) => must(c.state.sel === 'aht10' && x.step.text === '2 / 7', 'stepper next')],
  ['step prev', (x) => x.step.prev(), (x) => must(c.state.sel === 'bmp280', 'stepper prev')],
  ['back', (x) => x.back()],
  ['select DS18B20', (x) => x.groups.find((g) => g.title.startsWith('Digital')).rows[0].pick()],
  ['tick DQ', (x) => x.d.rows.find((r) => r.pin === 'DQ').toggle()],
  ['open picker', (x) => x.togglePicker(), (x) => must(x.pk.free.some((q) => q.id === '~D9' && q.note === 'Timer1'), 'pro timer notes')],
  ['preview D12', (x) => x.pk.free.find((q) => pid(q) === 'D12').enter()],
  ['pick D3 (START off)', (x) => x.pk.ob.find((q) => pid(q) === 'D3').pick(), (x) => must(!(c.state.wired || {})["ds18b20:DQ"] && !c.state.onb.start, 'rewire unticks DQ, START off')],
  ['open picker 2', (x) => x.togglePicker()],
  ['pick D5', (x) => x.pk.free.find((q) => pid(q) === 'D5').pick()],
  ['LED on (conflict)', (x) => x.strip.find((q) => q.label === 'Rote LED').toggle(), (x) => must(x.alert.show && x.errs.length === 1 && x.tabs[0].hasBadge, 'alert pill + hw badge')],
  ['alert pill fix', (x) => x.alert.fix(), (x) => must(!x.alert.show && !c.state.onb.led, 'pill fix turns LED off')],
  ['LED on again', (x) => x.strip.find((q) => q.label === 'Rote LED').toggle()],
  ['variant H-D5 a', (x) => x.setAvA(), (x) => must(!x.alert.show, 'no pill in (a)')],
  ['tab checks', (x) => tabGo(x, 'checks')],
  ['err act: LED off', (x) => x.errs[0].acts[0].go()],
  ['pre 1', (x) => x.preItems.find((it) => !it.checked).toggle()],
  ['pre 2', (x) => x.preItems.find((it) => !it.checked).toggle()],
  ['pre 3', (x) => x.preItems.find((it) => !it.checked).toggle()],
  ['pre 4', (x) => x.preItems.find((it) => !it.checked).toggle()],
  ['pre 5', (x) => x.preItems.find((it) => !it.checked).toggle(), (x) => must(x.preReady && x.preItems.length === 5, 'ready after 5 dynamic items')],
  ['lab note', (x) => x.toggleLab()],
  ['beginner', (x) => x.setBeg()],
  ['tip act (ctx strip)', (x) => x.tips[0].acts[0].go(), (x) => must(x.ctx.show && x.ctx.name === 'AHT10', 'ctx strip on checks')],
  ['ctx open', (x) => x.ctx.open(), (x) => must(c.state.tab === 'modules' && x.v.modDetail, 'ctx opens detail')],
  ['beginner picker', (x) => { x.back(); }],
  ['beg select DS', (x) => x.groups.find((g) => g.title.startsWith('Digital')).rows[0].pick()],
  ['beg open picker', (x) => x.togglePicker(), (x) => must(x.pickerOpen && !x.pk.showRest && x.pk.begToggle, 'simplified picker for beginners')],
  ['beg why others', (x) => x.toggleWhyRes(), (x) => must(x.pk.showRest, 'reserved rows on demand')],
  ['variant H-D1 a', (x) => x.setTvA(), (x) => must(x.tabs.length === 4 && !x.showSub, '4 tabs')],
  ['tab board', (x) => tabGo(x, 'board')],
  ['hover digital', (x) => x.res[0].enter()],
  ['pin chip', (x) => x.res[0].lines[1].chips[0].pick()],
  ['close pop', (x) => x.closePop()],
  ['dip role 4 hover', (x) => x.dipRoles[3].enter()],
  ['dip role 1 pick', (x) => x.dipRoles[0].pick()],
  ['more current', (x) => x.res.find((r) => r.title === '5-V-Strom').toggleMore()],
  ['sram act', (x) => x.res.find((r) => r.title === 'Speicher (SRAM)').act(), (x) => must(c.state.sel === 'oled' && x.d.settings[0].whyOpen, 'sram link opens OLED setting')],
  ['oled paged', (x) => x.d.settings[0].opts[1].pick(), (x) => must(x.sramPct === 22, 'paged SRAM: 210 + 87 + 136 + 26 = 459 B = 22 %')],
  ['intermediate', (x) => x.setInt()],
  ['tab board 2', (x) => tabGo(x, 'board')],
  ['all pins', (x) => x.toggleAllPins(), (x) => must(x.allPinsOpen && x.allPins.length === 20, 'all pins table')],
  ['hdr H3', (x) => x.res.find((r) => r.title === 'I²C-Bus').lines[1].chips[2].pick()],
  ['dip pinned', (x) => x.res.find((r) => r.isDip).toggle()],
  ['leave res', (x) => x.leaveRes()],
  ['radio slot on (uart)', (x) => x.strip.find((q) => q.label === 'Funk-Slot').toggle()],
  ['tab modules', (x) => tabGo(x, 'modules')],
  ['select SELECT (ob)', (x) => x.groups.find((g) => g.title === 'Onboard').rows[0].pick()],
  ['show code', (x) => x.showCode(), (x) => must(x.v.code && x.ctx.show, 'code tab with ctx')],
  ['variant b', (x) => x.setTvB()],
  ['hw tab', (x) => tabGo(x, 'hw'), (x) => must(c.state.tab === 'modules', 'hw returns to last hw tab')],
  ['ob toggle off', (x) => x.d.obToggle()],
  ['clear', (x) => x.clearSel()],
  ['select AHT10', (x) => { x.groups[0].rows[1].pick(); }],
  ['remove it', (x) => x.d.remove()],
  ['reset', (x) => x.reset(), (x) => must(x.ma === 227 && c.state.tabVariant === 'b' && c.state.level === 'intermediate', 'reset keeps view')]
];
for (const [label, fn, check] of steps) {
  fn(v); v = render();
  if (check) check(v);
  console.log(label.padEnd(26), `tab=${c.state.tab} sel=${c.state.sel} dq=${c.state.dq} ma=${v.ma} sram=${v.sramPct}% errs=${v.errs.length} tips=${v.tips.length} chip=${v.chip.text} tabs=${badges(v)} wired=${Object.keys(c.state.wired || {}).length} pill=${v.alert.show ? 'y' : '-'} ctx=${v.ctx.show ? v.ctx.name : '-'} pop=${v.pop.show ? v.pop.title : '-'}`);
}
c.setState({ pop: 'H3_VCC' }); v = render();
console.log('pop H3_VCC:', v.pop.title, '|', v.pop.state, '|', v.pop.owner, '|', v.pop.why);
c.setState({ pop: null, tab: 'board', level: 'beginner' }); v = render();
console.log('beginner board blocks:', v.res.map((r) => r.title).join(', '));
c.setState({ onb: Object.assign({}, c.state.onb, { wireless: true }) }); v = render();
console.log('beginner + radio slot:', v.res.map((r) => r.title).join(', '));
c.setState({ tab: 'checks', level: 'intermediate' }); v = render();
console.log('pre items:', v.preItems.map((it) => (it.checked ? '[x] ' : '[ ] ') + it.text).join(' || '));
console.log('ready:', v.readyText, '|', v.readySub);
console.log(problems.size ? 'PROBLEMS:\n' + [...problems].join('\n') : 'All holes resolved, no problems.');
if (problems.size) process.exitCode = 1;
