// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure, DOM-Free Parser for Structured Driver-Pack HTML Guides & Pitfall Deduplication

import type { LocalizedPitfall } from '../types';

export interface DocHtmlSection {
  titleHtml: string;
  titleText: string;
  bodyHtml: string;
}

export interface ParsedPhysicsGuide {
  introHtml: string;
  electricalSections: DocHtmlSection[];
  factsTitleHtml: string;
  factsHtml: string;
}

export interface ParsedDriverGuide {
  introHtml: string;
  extraSections: DocHtmlSection[];
  exampleTitleHtml: string;
  exampleHtml: string;
  examplePlainCode: string;
}

export interface MergedInfoPitfall {
  severity: 'critical' | 'warning' | 'tip';
  text: string;
}

export function decodeBasicHtmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

export function stripHtmlTags(html: string): string {
  return decodeBasicHtmlEntities(String(html || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function unwrapDocFragment(html: string): string {
  const trimmed = String(html || '').trim();
  const m = /^<div\s+class="[^"]*kcomp-doc-fragment[^"]*"[^>]*>([\s\S]*)<\/div>$/i.exec(trimmed);
  return (m ? m[1] : trimmed).trim();
}

function splitByH3(html: string): { preamble: string; sections: DocHtmlSection[] } {
  const inner = unwrapDocFragment(html);
  if (!inner) return { preamble: '', sections: [] };

  const h3Re = /<h3>([\s\S]*?)<\/h3>/gi;
  const matches: Array<{ index: number; end: number; titleHtml: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = h3Re.exec(inner)) !== null) {
    matches.push({ index: m.index, end: h3Re.lastIndex, titleHtml: m[1].trim() });
  }
  if (!matches.length) {
    return { preamble: inner, sections: [] };
  }

  const preamble = inner.slice(0, matches[0].index).trim();
  const sections: DocHtmlSection[] = matches.map((cur, idx) => {
    const nextStart = idx + 1 < matches.length ? matches[idx + 1].index : inner.length;
    return {
      titleHtml: cur.titleHtml,
      titleText: stripHtmlTags(cur.titleHtml),
      bodyHtml: inner.slice(cur.end, nextStart).trim()
    };
  });
  return { preamble, sections };
}

const PHYSICS_INTRO_RE = /(?:was ist das|was sind sie|what is it|what are they|çfarë është|çfarë janë)/i;
const PHYSICS_FACTS_RE = /(?:hardware-fakten|hardware facts|fakte kryesore harduerike)/i;

function stripStaticPdfSignalFlow(bodyHtml: string): string {
  return bodyHtml
    // Strip static printable-PDF SVG signal flow (replaced by theme-aware native signal flow chain)
    .replace(/<div\s+class="kcomp-signal-flow"[^>]*>[\s\S]*?<\/div>/gi, '')
    .trim();
}

function cleanHardwareFactsHtml(bodyHtml: string): string {
  return stripStaticPdfSignalFlow(bodyHtml)
    // Strip duplicate inline text bullet for Signal Flow
    .replace(/<li>\s*<strong>\s*(?:Signalfluss|Signal\s+Flow|Rrjedha\s+e\s+Sinjalit)\s*:?\s*<\/strong>[\s\S]*?<\/li>/gi, '')
    .replace(/<ul>\s*<\/ul>/gi, '')
    .trim();
}

export function parsePhysicsGuideHtml(html: string | null | undefined): ParsedPhysicsGuide {
  const empty: ParsedPhysicsGuide = { introHtml: '', electricalSections: [], factsTitleHtml: '', factsHtml: '' };
  if (!html) return empty;

  const { preamble, sections } = splitByH3(html);
  if (!sections.length) {
    return { ...empty, introHtml: stripStaticPdfSignalFlow(preamble) };
  }

  let introHtml = stripStaticPdfSignalFlow(preamble);
  const electricalSections: DocHtmlSection[] = [];
  let factsTitleHtml = '';
  let factsHtml = '';

  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i];
    if (!introHtml && (PHYSICS_INTRO_RE.test(sec.titleText) || (i === 0 && !/⚡/.test(sec.titleHtml)))) {
      introHtml = stripStaticPdfSignalFlow(sec.bodyHtml);
      continue;
    }
    if (PHYSICS_FACTS_RE.test(sec.titleText)) {
      factsTitleHtml = sec.titleHtml.replace(/:+\s*$/, '');
      factsHtml = cleanHardwareFactsHtml(sec.bodyHtml);
      continue;
    }
    const cleanedBody = stripStaticPdfSignalFlow(sec.bodyHtml);
    if (cleanedBody) {
      electricalSections.push({ ...sec, bodyHtml: cleanedBody });
    }
  }

  return { introHtml, electricalSections, factsTitleHtml, factsHtml };
}

const DRIVER_FUNC_REF_RE = /(?:funktionsreferenz|function reference|referenca e funksioneve)/i;
const DRIVER_EXAMPLE_RE = /(?:beispielprogramm|sample program|example program|program shembull)/i;

function cleanDriverIntroHtml(bodyHtml: string): string {
  return bodyHtml
    // Strip redundant "Verwendung / Usage: #include <...>" line (handled by dedicated Copy Include row)
    .replace(/<p>\s*<strong>\s*(?:Verwendung|Usage|Përdorimi)\s*:?\s*<\/strong>[\s\S]*?<\/p>/gi, '')
    .trim();
}

function extractPlainCodeFromPre(html: string): string {
  const m = /<pre[^>]*>\s*<code[^>]*>([\s\S]*?)<\/code>\s*<\/pre>/i.exec(html);
  if (!m) return '';
  return decodeBasicHtmlEntities(m[1].replace(/<[^>]+>/g, '')).trim();
}

export function parseDriverGuideHtml(html: string | null | undefined): ParsedDriverGuide {
  const empty: ParsedDriverGuide = {
    introHtml: '',
    extraSections: [],
    exampleTitleHtml: '',
    exampleHtml: '',
    examplePlainCode: ''
  };
  if (!html) return empty;

  const { preamble, sections } = splitByH3(html);
  if (!sections.length) {
    return { ...empty, introHtml: cleanDriverIntroHtml(preamble) };
  }

  let introHtml = cleanDriverIntroHtml(preamble);
  const extraSections: DocHtmlSection[] = [];
  let exampleTitleHtml = '';
  let exampleHtml = '';
  let examplePlainCode = '';

  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i];
    // 1. Header intro section (e.g. "📚 <code>kcomp_bmi160.h</code>" or "🗂️ <code>kcomp_oled_paged.h</code>")
    if (i === 0 && (sec.titleHtml.includes('kcomp_') || /^📚|^🗂/.test(sec.titleHtml))) {
      const cleaned = cleanDriverIntroHtml(sec.bodyHtml);
      if (cleaned) introHtml = introHtml ? `${introHtml}\n${cleaned}` : cleaned;
      continue;
    }
    // 2. Skip static Function Reference tables (unified into the interactive click-to-copy API card!)
    if (DRIVER_FUNC_REF_RE.test(sec.titleText)) {
      continue;
    }
    // 3. Extract Example Program into dedicated collapsible block with Copy Code button
    if (DRIVER_EXAMPLE_RE.test(sec.titleText)) {
      exampleTitleHtml = sec.titleHtml;
      exampleHtml = sec.bodyHtml;
      examplePlainCode = extractPlainCodeFromPre(sec.bodyHtml);
      continue;
    }
    // 4. Keep all value-add reference sections (Data Structure tables, Notes, Enums, Joystick states, Macros, etc.)
    if (sec.bodyHtml) {
      extraSections.push(sec);
    }
  }

  return { introHtml, extraSections, exampleTitleHtml, exampleHtml, examplePlainCode };
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'not', 'use', 'can', 'when', 'only', 'also',
  'der', 'die', 'das', 'und', 'für', 'mit', 'ist', 'sind', 'nicht', 'bei', 'nur', 'oder', 'auf', 'von', 'aus', 'ein', 'eine', 'wird', 'zum', 'zur', 'dem', 'den', 'des', 'als', 'über', 'wenn', 'muss', 'kann',
  'dhe', 'për', 'me', 'nga', 'ose', 'nuk', 'një', 'është', 'janë', 'kur', 'vetëm', 'në'
]);

function extractSignificantTokens(text: string): Set<string> {
  const norm = text
    .toLowerCase()
    .replace(/[äöü]/g, (c) => ({ ä: 'ae', ö: 'oe', ü: 'ue' }[c] || c))
    .replace(/[^a-z0-9_]+/g, ' ');
  const out = new Set<string>();
  for (const tok of norm.split(/\s+/)) {
    if (!tok || STOP_WORDS.has(tok)) continue;
    if (tok.length >= 3 || /^0x[0-9a-f]+$/.test(tok) || /^\d+$/.test(tok)) {
      out.add(tok);
    }
  }
  return out;
}

function isNearDuplicatePitfall(a: string, b: string): boolean {
  const normA = a.trim().toLowerCase();
  const normB = b.trim().toLowerCase();
  if (normA === normB || normA.includes(normB) || normB.includes(normA)) return true;

  const tokA = extractSignificantTokens(a);
  const tokB = extractSignificantTokens(b);
  if (!tokA.size || !tokB.size) return false;

  let shared = 0;
  for (const t of tokA) {
    if (tokB.has(t)) shared++;
  }
  const minSize = Math.min(tokA.size, tokB.size);
  return (minSize >= 3 && shared / minSize >= 0.5) || (shared >= 4 && shared / minSize >= 0.34);
}

const SEVERITY_RANK: Record<MergedInfoPitfall['severity'], number> = {
  critical: 3,
  warning: 2,
  tip: 1
};

export function mergeInfoPitfalls(
  hwPitfalls: ReadonlyArray<LocalizedPitfall> | undefined,
  driverPitfalls: ReadonlyArray<LocalizedPitfall> | undefined,
  legacyTips: ReadonlyArray<string> = []
): MergedInfoPitfall[] {
  const candidates: MergedInfoPitfall[] = [];

  // Put richer driver pitfalls first so overlapping shorter hardware summaries merge into them cleanly
  for (const pf of driverPitfalls || []) {
    if (pf.text?.trim()) {
      candidates.push({ severity: pf.severity || 'warning', text: pf.text.trim() });
    }
  }
  for (const pf of hwPitfalls || []) {
    if (pf.text?.trim()) {
      candidates.push({ severity: pf.severity || 'warning', text: pf.text.trim() });
    }
  }
  if (!candidates.length) {
    for (const tip of legacyTips) {
      if (tip?.trim()) {
        candidates.push({ severity: 'tip', text: tip.trim() });
      }
    }
  }

  const merged: MergedInfoPitfall[] = [];
  for (const item of candidates) {
    const dupIdx = merged.findIndex((existing) => isNearDuplicatePitfall(existing.text, item.text));
    if (dupIdx === -1) {
      merged.push(item);
    } else {
      // Keep the longer/more informative explanation while preserving the highest severity
      const existing = merged[dupIdx];
      const bestSeverity = SEVERITY_RANK[item.severity] > SEVERITY_RANK[existing.severity]
        ? item.severity
        : existing.severity;
      merged[dupIdx] = {
        severity: bestSeverity,
        text: item.text.length > existing.text.length ? item.text : existing.text
      };
    }
  }

  return merged;
}
