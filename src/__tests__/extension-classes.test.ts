// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #154, #158 Every class in the markup has a rule, or a script looks for it; the settings of the AI assistant are built like
// the section of the compile servers. markup-classes.test.ts has examples of what the scan reads.
import { readFileSync, readdirSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AI_STORAGE_KEY, aiStore } from '../extensions/ai-assistant/ai-store';
import { renderAiSettingsPanel } from '../extensions/ai-assistant/settings-panel';
import { settingsStore } from '../store/settings';
import { setHtml } from '../ui/markup';
import { bindCompileSection, renderCompileSectionHtml } from '../ui/modals/settings/compile-section';
import { cascade, cssRules, element, valueAt } from './helpers/css-cascade';
import { byClass, compounds, idleClasses, scanMarkup, type Markup } from './helpers/markup-classes';
import { openSources } from './helpers/string-values';
import { until } from './helpers/waiting';

/** Classes that may stay without a rule, each with its file, and why. */
const NO_RULE_NEEDED: Record<string, string> = {
  'is-assistant (src/extensions/ai-assistant/drawer-view.ts)': 'comes from the role of a message; an answer has the plain look of .ai-msg'
};

const ROOT = `${process.cwd().replace(/\\/g, '/')}/`;
const EXTENSIONS = readdirSync('src/extensions', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => `src/extensions/${d.name}/`);
const filesOf = (dir: string, end: string): string[] => readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith(end)).map((f) => `${dir}/${f.replace(/\\/g, '/')}`.replace('//', '/'));
const read = (file: string): string => readFileSync(file, 'utf8');
/** Part of the page, with rules of their own. */
const DRAWINGS = filesOf('src/boards', 'board.svg');

/** All sources that write markup, `index.html` and the drawings of the boards. The script of an exported page is read like a file of its own. */
function scanApp(): Markup {
  const files = filesOf('src', '.ts').filter((f) => !/__tests__|catalog\/packs/.test(f)).map((f) => ROOT + f);
  const scripts = files.map((f) => [`${f}.script.js`, /<script>([\s\S]*?)<\/script>/.exec(read(f))?.[1].replace(/\$\{[^}]*\}/g, '0') ?? '']);
  return scanMarkup(openSources(files, Object.fromEntries(scripts.filter(([, code]) => code))), Object.fromEntries(['index.html', ...DRAWINGS].map((f) => [f, read(f)])));
}

describe('#154, #158 classes in the markup', () => {
  let app: Markup;
  let idle: string[];
  const isExtension = (file: string): boolean => EXTENSIONS.some((dir) => file.startsWith(ROOT + dir));

  beforeAll(() => {
    app = scanApp();
    const partials = compounds(cascade());
    const added = new Map(EXTENSIONS.map((dir) => [dir, compounds(filesOf(dir, '.css').flatMap((f) => cssRules(f, read(f))))]));
    const drawn = DRAWINGS.map((f) => compounds(cssRules(f, app.styles.get(f) ?? '')));
    // The app has places that an extension fills and styles, like `#topbarExtensionSlot`.
    const everywhere = byClass(partials, ...added.values(), ...drawn);
    // An extension has the partials and its own stylesheet, so has the editor of the documents; an exported page has only its own.
    const own = new Map([...app.styles].map(([file, css]) => [file, byClass(app.pages.has(file) ? [] : partials, compounds(cssRules(file, css)))]));
    for (const [dir, rules] of added) {
      const styled = byClass(partials, rules);
      app.uses.filter((u) => u.file.startsWith(ROOT + dir)).forEach((u) => own.set(u.file, styled));
    }
    idle = idleClasses(app, (file) => own.get(file) ?? everywhere, isExtension).map((found) => found.replace(ROOT, ''));
  }, 240_000);

  it('every class has a rule that can apply to its element, or a script looks for it', () => {
    expect(idle.filter((found) => !(found in NO_RULE_NEEDED))).toEqual([]);
    expect(idle, 'exceptions that are still needed').toEqual(Object.keys(NO_RULE_NEEDED));
  });

  it('the scan reads every class, and the files with a stylesheet of their own', () => {
    expect(app.unread.map((u) => u.replace(ROOT, ''))).toEqual([]);
    const seen = (uses: Markup['uses']): number => new Set(uses.flatMap((u) => u.names)).size;
    expect(seen(app.uses), 'classes of the app').toBeGreaterThan(1200);
    expect(seen(app.uses.filter((u) => isExtension(u.file))), 'classes of the extensions').toBeGreaterThan(60);
    expect(seen(app.uses.filter((u) => u.file === 'index.html')), 'classes of index.html').toBeGreaterThan(150);
    expect([...app.styles.keys()].map((f) => f.replace(ROOT, '')).sort()).toEqual([...DRAWINGS, 'src/core/shield/export/ibom.ts', 'src/core/shield/export/paper-template.ts', 'src/ui/doc-editor.ts'].sort());
    expect([...app.pages].map((f) => f.replace(ROOT, '')).sort()).toEqual(['src/core/shield/export/ibom.ts', 'src/core/shield/export/paper-template.ts']);
  });
});

describe('#154 AI settings look like the compile servers', () => {
  const host = document.createElement('div');
  const model = document.createElement('div');
  const click = (sel: string): void => host.querySelector<HTMLElement>(sel)!.click();
  /** Tag and classes from the element up to its section, without what only one of the two has. */
  const path = (root: HTMLElement, sel: string): string[] => {
    const out: string[] = [];
    for (let e = root.querySelector(sel); e && e !== root; e = e.parentElement) out.push([e.localName, ...[...e.classList].filter((c) => c !== 'ai-srv-name')].join('.'));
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
    const draw = (): void => { setHtml(model, renderCompileSectionHtml(settingsStore.get())); bindCompileSection(model, draw); };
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

  it('a long address in the hint of a link breaks and does not widen the dialog (#158)', () => {
    for (const root of [host, model]) {
      const chain = path(root, '.settings-srv-pending code').reverse().join(' ');
      expect(valueAt(element(chain), 'overflow-wrap', 390), chain).toBe('anywhere');
    }
  });

  it('the result of a test stands below name and buttons, inside the row', async () => {
    let answer: (r: Response) => void = () => {};
    vi.stubGlobal('fetch', () => new Promise<Response>((r) => { answer = r; }));
    const row = (): HTMLElement => host.querySelector<HTMLElement>('[data-ai-test="b"]')!.closest<HTMLElement>('.settings-srv-row')!;
    click('[data-ai-test="b"]');
    expect([...row().children].map((c) => c.className)).toEqual(['settings-srv-main', 'settings-srv-probe is-loading']);
    answer(new Response(JSON.stringify({ data: [{ id: 'model-b' }] }), { status: 200 }));
    await until(() => expect([...row().children].map((c) => c.className)).toEqual(['settings-srv-main', 'settings-srv-probe is-ok']));
    click('[data-ai-test="b"]');
    answer(new Response('', { status: 401 }));
    await until(() => expect([...row().children].map((c) => c.className)).toEqual(['settings-srv-main', 'settings-srv-probe is-err']));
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
