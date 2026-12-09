// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency, DOM-Free YAML-Frontmatter Parser & Serializer for catalog/modules/<id>/guide.<lang>.md
import type {
  ModuleDocQuality,
  ModuleGuideDoc,
  ModuleGuidePitfall,
  ModuleGuideSection,
  SignalFlowDirection
} from '../types';
export { moduleGuideToPhysicsGuide, renderGuideMarkdownToSafeHtml } from './module-markdown';

const VALID_SEVERITIES = new Set(['critical', 'warning', 'tip']);
const VALID_FLOW_DIRS = new Set(['in', 'out', 'bi']);

function unquoteYamlScalar(raw: string): string {
  const s = raw.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try {
      return JSON.parse(s) as string;
    } catch {
      return s.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
  }
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  return s;
}

function quoteYamlScalar(value: string): string {
  const s = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  if (!s) return '""';
  const needsQuotes =
    /^[\s\-?:,\[\]{}#&*!|>'"%@`]|[\s:#]$|[:#]\s|\t/.test(s) ||
    /^(?:true|false|null|~|yes|no|on|off|[-+]?(?:0x[0-9a-f]+|\d+(?:\.\d+)?))$/i.test(s);
  return needsQuotes ? JSON.stringify(s) : s;
}

function slugifyHeading(title: string, idx: number): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return slug || `section_${idx + 1}`;
}

export function splitPrincipleSections(markdownBody: string): ModuleGuideSection[] {
  const clean = markdownBody.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];

  const lines = clean.split('\n');
  const sections: ModuleGuideSection[] = [];
  let curTitle: string | null = null;
  let curLines: string[] = [];

  const flush = (): void => {
    const body = curLines.join('\n').trim();
    if (curTitle && body) {
      sections.push({
        id: slugifyHeading(curTitle, sections.length),
        title: curTitle,
        markdown: body
      });
    }
    curLines = [];
  };

  let sawHeading = false;
  for (const line of lines) {
    const hMatch = line.match(/^###\s+(.+?)\s*$/);
    if (hMatch) {
      if (sawHeading) flush();
      else if (curLines.join('\n').trim()) {
        // Leading text before first ### heading becomes the primary electrical section
        sections.push({
          id: 'electrical',
          title: '⚡ Electrical Explanation',
          markdown: curLines.join('\n').trim()
        });
        curLines = [];
      }
      sawHeading = true;
      curTitle = hMatch[1].trim();
    } else {
      curLines.push(line);
    }
  }
  if (sawHeading) flush();

  return sections;
}

export function parseModuleGuideMarkdown(
  rawContent: string,
  moduleId: string,
  locale: string
): ModuleGuideDoc {
  const normalized = String(rawContent || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  let frontmatterRaw = '';
  let bodyRaw = normalized.trim();

  if (normalized.startsWith('---\n')) {
    const endIdx = normalized.indexOf('\n---', 4);
    if (endIdx !== -1) {
      frontmatterRaw = normalized.slice(4, endIdx);
      const afterEnd = normalized.slice(endIdx + 4);
      bodyRaw = afterEnd.replace(/^\s*\n/, '').trim();
    }
  }

  const scalars: Record<string, string> = {};
  const lists: Record<string, string[]> = {};
  const pitfalls: ModuleGuidePitfall[] = [];

  let activeListKey: string | null = null;
  let pendingPitfallObj: { severity?: string; id?: string; category?: string; text?: string } | null = null;

  const flushPendingPitfall = (): void => {
    if (!pendingPitfallObj) return;
    const text = (pendingPitfallObj.text || '').trim();
    const sev = VALID_SEVERITIES.has(pendingPitfallObj.severity || '')
      ? (pendingPitfallObj.severity as ModuleGuidePitfall['severity'])
      : 'warning';
    if (text) {
      pitfalls.push({
        id: pendingPitfallObj.id || `${moduleId}-hw-${pitfalls.length + 1}`,
        severity: sev,
        ...(pendingPitfallObj.category
          ? { category: pendingPitfallObj.category as ModuleGuidePitfall['category'] }
          : {}),
        text
      });
    }
    pendingPitfallObj = null;
  };

  for (const rawLine of frontmatterRaw.split('\n')) {
    if (!rawLine.trim() || rawLine.trim().startsWith('#')) continue;

    // Top-level key: value or key:
    const topMatch = rawLine.match(/^([a-zA-Z][a-zA-Z0-9_]*)\s*:\s*(.*)$/);
    if (topMatch) {
      flushPendingPitfall();
      const key = topMatch[1];
      const val = topMatch[2].trim();
      if (!val) {
        activeListKey = key;
        if (!lists[key]) lists[key] = [];
      } else if (val === '[]') {
        activeListKey = null;
        lists[key] = [];
      } else {
        activeListKey = null;
        scalars[key] = unquoteYamlScalar(val);
      }
      continue;
    }

    // List item under activeListKey
    const itemMatch = rawLine.match(/^\s+-\s+(.*)$/);
    if (itemMatch && activeListKey) {
      const rest = itemMatch[1].trim();
      if (activeListKey === 'hardwarePitfalls') {
        flushPendingPitfall();
        const shortMatch = rest.match(/^(critical|warning|tip)\s*:\s*(.+)$/);
        if (shortMatch) {
          const text = unquoteYamlScalar(shortMatch[2]);
          if (text) {
            pitfalls.push({
              id: `${moduleId}-hw-${pitfalls.length + 1}`,
              severity: shortMatch[1] as ModuleGuidePitfall['severity'],
              text
            });
          }
        } else {
          const objFirst = rest.match(/^([a-zA-Z][a-zA-Z0-9_]*)\s*:\s*(.*)$/);
          if (objFirst) {
            pendingPitfallObj = { [objFirst[1]]: unquoteYamlScalar(objFirst[2]) };
          } else {
            const text = unquoteYamlScalar(rest);
            if (text) {
              pitfalls.push({
                id: `${moduleId}-hw-${pitfalls.length + 1}`,
                severity: 'warning',
                text
              });
            }
          }
        }
      } else {
        const cleaned = unquoteYamlScalar(rest);
        if (cleaned) lists[activeListKey].push(cleaned);
      }
      continue;
    }

    // Continuation property inside a multi-line object list item (e.g. hardwarePitfalls)
    const subMatch = rawLine.match(/^\s{4,}([a-zA-Z][a-zA-Z0-9_]*)\s*:\s*(.*)$/);
    if (subMatch && pendingPitfallObj) {
      pendingPitfallObj[subMatch[1] as keyof typeof pendingPitfallObj] = unquoteYamlScalar(subMatch[2]);
    }
  }
  flushPendingPitfall();

  const flowDir: SignalFlowDirection = VALID_FLOW_DIRS.has(scalars.flowDir)
    ? (scalars.flowDir as SignalFlowDirection)
    : 'in';
  const docQuality: ModuleDocQuality | undefined =
    scalars.docQuality === 'draft' || scalars.docQuality === 'reviewed'
      ? scalars.docQuality
      : undefined;

  return {
    moduleId,
    locale,
    ...(docQuality ? { docQuality } : {}),
    ...(scalars.sourceHash ? { sourceHash: scalars.sourceHash } : {}),
    ...(scalars.friendlyName ? { friendlyName: scalars.friendlyName } : {}),
    ...(scalars.subtitle ? { subtitle: scalars.subtitle } : {}),
    ...(scalars.maxReason ? { maxReason: scalars.maxReason } : {}),
    ...(scalars.shortWarn ? { shortWarn: scalars.shortWarn } : {}),
    ...(scalars.protoNote ? { protoNote: scalars.protoNote } : {}),
    ...(scalars.howToConnect ? { howToConnect: scalars.howToConnect } : {}),
    summary: scalars.summary || '',
    ideas: lists.ideas || [],
    flowDir,
    flow: lists.flow || [],
    ...(scalars.flowNote ? { flowNote: scalars.flowNote } : {}),
    hardwarePitfalls: pitfalls,
    principleMarkdown: bodyRaw,
    principleSections: splitPrincipleSections(bodyRaw)
  };
}

export function serializeModuleGuideMarkdown(doc: {
  docQuality?: ModuleDocQuality;
  sourceHash?: string;
  friendlyName?: string;
  subtitle?: string;
  maxReason?: string;
  shortWarn?: string;
  protoNote?: string;
  howToConnect?: string;
  summary: string;
  ideas: ReadonlyArray<string>;
  flowDir: SignalFlowDirection;
  flow: ReadonlyArray<string>;
  flowNote?: string;
  hardwarePitfalls: ReadonlyArray<{ severity: 'critical' | 'warning' | 'tip'; text: string }>;
  principleMarkdown: string;
}): string {
  const fm: string[] = ['---'];
  if (doc.docQuality) fm.push(`docQuality: ${doc.docQuality}`);
  if (doc.sourceHash) fm.push(`sourceHash: ${quoteYamlScalar(doc.sourceHash)}`);
  if (doc.friendlyName) fm.push(`friendlyName: ${quoteYamlScalar(doc.friendlyName)}`);
  if (doc.subtitle) fm.push(`subtitle: ${quoteYamlScalar(doc.subtitle)}`);
  if (doc.maxReason) fm.push(`maxReason: ${quoteYamlScalar(doc.maxReason)}`);
  if (doc.shortWarn) fm.push(`shortWarn: ${quoteYamlScalar(doc.shortWarn)}`);
  if (doc.protoNote) fm.push(`protoNote: ${quoteYamlScalar(doc.protoNote)}`);
  if (doc.howToConnect) fm.push(`howToConnect: ${quoteYamlScalar(doc.howToConnect)}`);
  fm.push(`summary: ${quoteYamlScalar(doc.summary)}`);

  if (doc.ideas.length) {
    fm.push('ideas:');
    for (const idea of doc.ideas) {
      if (idea.trim()) fm.push(`  - ${quoteYamlScalar(idea)}`);
    }
  } else {
    fm.push('ideas: []');
  }

  fm.push(`flowDir: ${doc.flowDir || 'in'}`);
  if (doc.flow.length) {
    fm.push('flow:');
    for (const step of doc.flow) {
      if (step.trim()) fm.push(`  - ${quoteYamlScalar(step)}`);
    }
  } else {
    fm.push('flow: []');
  }
  if (doc.flowNote) fm.push(`flowNote: ${quoteYamlScalar(doc.flowNote)}`);

  if (doc.hardwarePitfalls.length) {
    fm.push('hardwarePitfalls:');
    for (const pf of doc.hardwarePitfalls) {
      const sev = VALID_SEVERITIES.has(pf.severity) ? pf.severity : 'warning';
      if (pf.text.trim()) fm.push(`  - ${sev}: ${quoteYamlScalar(pf.text)}`);
    }
  } else {
    fm.push('hardwarePitfalls: []');
  }

  fm.push('---');
  const body = doc.principleMarkdown.replace(/\r\n/g, '\n').trim();
  return body ? `${fm.join('\n')}\n\n${body}\n` : `${fm.join('\n')}\n`;
}

export function mergeModuleGuideWithEnFallback(
  loc: ModuleGuideDoc | null | undefined,
  en: ModuleGuideDoc | null | undefined
): ModuleGuideDoc | null {
  if (!loc) return en ?? null;
  if (!en) return loc;
  const pick = (a?: string, b?: string): string | undefined => {
    if (a && a.trim().length > 0) return a;
    if (b && b.trim().length > 0) return b;
    return undefined;
  };
  const body = pick(loc.principleMarkdown, en.principleMarkdown) || '';
  return {
    moduleId: loc.moduleId || en.moduleId,
    locale: loc.locale,
    docQuality: loc.docQuality ?? en.docQuality,
    sourceHash: loc.sourceHash,
    friendlyName: pick(loc.friendlyName, en.friendlyName),
    subtitle: pick(loc.subtitle, en.subtitle),
    maxReason: pick(loc.maxReason, en.maxReason),
    shortWarn: pick(loc.shortWarn, en.shortWarn),
    protoNote: pick(loc.protoNote, en.protoNote),
    howToConnect: pick(loc.howToConnect, en.howToConnect),
    summary: pick(loc.summary, en.summary) || '',
    ideas: loc.ideas.length ? loc.ideas : en.ideas,
    flowDir: loc.flow.length ? loc.flowDir : en.flowDir,
    flow: loc.flow.length ? loc.flow : en.flow,
    flowNote: pick(loc.flowNote, en.flowNote),
    hardwarePitfalls: loc.hardwarePitfalls.length ? loc.hardwarePitfalls : en.hardwarePitfalls,
    principleMarkdown: body,
    principleSections: loc.principleSections.length
      ? loc.principleSections
      : (loc.principleMarkdown.trim() ? [] : en.principleSections)
  };
}
