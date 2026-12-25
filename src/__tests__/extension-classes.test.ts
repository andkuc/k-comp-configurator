// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #154 Every class in the markup of an extension has a rule, in the partials or in the stylesheet of the extension, and the
// settings of the AI assistant are built like the section of the compile servers.
import { readFileSync, readdirSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AI_STORAGE_KEY, aiStore } from '../extensions/ai-assistant/ai-store';
import { renderAiSettingsPanel } from '../extensions/ai-assistant/settings-panel';
import type { AiChatMessage } from '../extensions/ai-assistant/types';
import { settingsStore } from '../store/settings';
import { bindCompileSection, renderCompileSectionHtml } from '../ui/modals/settings/compile-section';
import { cascade, cssRules } from './helpers/css-cascade';
import { classUses, compounds, withoutRule } from './helpers/markup-classes';

const ROLES = { user: 'is-user', assistant: 'is-assistant', error: 'is-error' } satisfies Record<AiChatMessage['role'], string>;
/** Names built from data, with everything they can become. */
const COMPOSED = { 'is-${m.role}': Object.values(ROLES) };
/** Classes that may stay without a rule, and why. */
const NO_RULE_NEEDED: Record<string, string> = {
  'is-assistant': 'comes from the role of a message; an answer has the plain look of .ai-msg'
};

const EXTENSIONS = readdirSync('src/extensions', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => `src/extensions/${d.name}`);
const filesOf = (dir: string, end: string): string[] => readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith(end)).map((f) => `${dir}/${f.replace(/\\/g, '/')}`);
const read = (file: string): string => readFileSync(file, 'utf8');

describe('#154 classes in the markup of extensions', () => {
  it('every class has a rule that can apply to its element', () => {
    expect(EXTENSIONS).toContain('src/extensions/ai-assistant');
    const missing: string[] = [];
    const seen = new Set<string>();
    for (const dir of EXTENSIONS) {
      const styled = compounds([...cascade(), ...filesOf(dir, '.css').flatMap((f) => cssRules(f, read(f)))]);
      for (const file of filesOf(dir, '.ts')) {
        const uses = classUses(read(file), COMPOSED);
        uses.flatMap((u) => u.classes).forEach((c) => seen.add(c));
        missing.push(...withoutRule(uses, styled).map((c) => `${c} (${file})`));
      }
    }
    expect(seen.size, 'classes this test looks at').toBeGreaterThan(60);
    const excused = missing.filter((m) => m.split(' ')[0] in NO_RULE_NEEDED);
    expect(missing.filter((m) => !excused.includes(m))).toEqual([]);
    expect(excused.map((m) => m.split(' ')[0]), 'exceptions that are still needed').toEqual(Object.keys(NO_RULE_NEEDED));
  });

  it('the scan reads conditions, constants, composed names and classes set by script', () => {
    const source = `const mark = kind === 'compiler' && bad ? 'is-alert' : '';
      \`<b class="a \${on ? 'is-on' : ''} \${mark}"></b><i class="b is-\${role}"></i>\`; el.className = 'c hidden'; el.classList.toggle('is-open', on);`;
    expect(classUses(source, { 'is-${role}': ['is-x', 'is-y'] }).map((u) => u.classes)).toEqual([['a', 'is-on', 'is-alert'], ['b', 'is-x', 'is-y'], ['c', 'hidden'], ['is-open']]);
    expect(() => classUses(source)).toThrow('is-${role}');
  });

  it('a state counts only with a rule for this element', () => {
    const styled = compounds(cssRules('x.css', '.a.is-on > .b:hover, .c, .c:where(.is-open, .is-shut):not(.d) {}'));
    const miss = (html: string): string[] => withoutRule(classUses(html), styled);
    expect(miss('<i class="a is-on">')).toEqual([]);
    expect(miss('<i class="b is-on">')).toEqual(['is-on']);
    expect(miss('<i class="c is-shut">')).toEqual([]);
    expect(miss('<i class="c d">')).toEqual(['d']);
  });
});

describe('#154 AI settings look like the compile servers', () => {
  const host = document.createElement('div');
  const model = document.createElement('div');
  const click = (sel: string): void => host.querySelector<HTMLElement>(sel)!.click();
  /** Tag and classes from the element up to its section, without what only one of the two has. */
  const path = (root: HTMLElement, sel: string): string[] => {
    const out: string[] = [];
    for (let e = root.querySelector(sel); e && e !== root; e = e.parentElement) out.push([e.localName, ...[...e.classList].filter((c) => !/^(?:ai-srv-|settings-(?:srv-list|compiler-group)$)/.test(c))].join('.'));
    if (out.length === 0) throw new Error(`missing ${sel}`);
    return out;
  };

  beforeEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    localStorage.setItem(AI_STORAGE_KEY, JSON.stringify({ enabled: true, activeProfileId: 'a', profiles: [
      { id: 'a', label: 'Lab', baseUrl: 'https://llm.example.org/api', model: 'model-a' }, { id: 'b', label: 'Laptop', baseUrl: 'http://localhost:11434/v1', model: 'model-b' }
    ] }));
    aiStore.init('?ai=https%3A%2F%2Fother.example.org%2Fapi&aiModel=model-c');
    renderAiSettingsPanel(host);
    settingsStore.init();
    settingsStore.addCompilerServer({ label: 'Lab', url: 'http://192.168.0.21:8787' }, true);
    settingsStore.setPendingCompilerUrl('http://192.168.0.20:8787');
    const draw = (): void => { model.innerHTML = renderCompileSectionHtml(settingsStore.get()); bindCompileSection(model, draw); };
    draw();
  });

  it('title, text, hint of a link, rows and form have the same structure', () => {
    const SAME: [ai: string, compile: string][] = [
      ['.settings-group-title', '.settings-group-title'],
      ['p', 'p'],
      ['#btnAiConfirmUrl', '#btnSettingsConfirmUrlSrv'],
      ['#btnAiDismissUrl', '#btnSettingsDismissUrlSrv'],
      ['.settings-srv-pending code', '.settings-srv-pending code'],
      ['[data-ai-select="a"]', '.settings-srv-row.is-active [data-compiler-select]'],
      ['.settings-srv-row.is-active code', '.settings-srv-row.is-active code'],
      ['[data-ai-test="a"]', '.settings-srv-row.is-active [data-compiler-test]'],
      ['[data-ai-remove="a"]', '.settings-srv-row.is-active [data-compiler-remove]'],
      ['#aiProfLabel', '#settingsCompilerLabel'],
      ['#aiAddProfileForm [type="submit"]', '#btnSettingsCompilerAdd'],
      ['.settings-srv-privacy', '.settings-srv-privacy']
    ];
    const bare = (p: string[]): string[] => p.map((s) => s.replace(/\.hidden$/, '')).filter((s) => s !== 'div.ai-settings-head-row');
    for (const [ai, compile] of SAME) expect(bare(path(host, ai)), ai).toEqual(bare(path(model, compile)));
  });

  it('the result of a test stands below name and buttons, inside the row', async () => {
    let answer: (r: Response) => void = () => {};
    vi.stubGlobal('fetch', () => new Promise<Response>((r) => { answer = r; }));
    const row = (): HTMLElement => host.querySelector<HTMLElement>('[data-ai-test="b"]')!.closest<HTMLElement>('.settings-srv-row')!;
    click('[data-ai-test="b"]');
    expect([...row().children].map((c) => c.className)).toEqual(['settings-srv-main', 'settings-srv-probe is-loading']);
    answer(new Response(JSON.stringify({ data: [{ id: 'model-b' }] }), { status: 200 }));
    await vi.waitFor(() => expect([...row().children].map((c) => c.className)).toEqual(['settings-srv-main', 'settings-srv-probe is-ok']));
    click('[data-ai-test="b"]');
    answer(new Response('', { status: 401 }));
    await vi.waitFor(() => expect([...row().children].map((c) => c.className)).toEqual(['settings-srv-main', 'settings-srv-probe is-err']));
  });

  it('the error of the form stands between fields and note, and an empty list has the box of the list', () => {
    host.querySelector<HTMLInputElement>('#aiProfUrl')!.value = 'ftp://x';
    host.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect([...host.querySelectorAll('form > :not(datalist)')].map((c) => c.className)).toEqual(['settings-row-title', 'settings-srv-form-grid', 'settings-srv-form-err', 'settings-srv-privacy']);
    click('[data-ai-remove="a"]');
    click('[data-ai-remove="b"]');
    expect(path(host, '.settings-row-desc')).toEqual(['span.settings-row-desc', 'div.settings-srv-row', 'div.settings-group-list', 'section.settings-group']);
  });
});
