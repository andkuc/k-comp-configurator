// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure, DOM-Free Pitfall Deduplication Utility for Hardware Physics & Driver Pack L10N Guides

import type { LocalizedPitfall } from '../types';

export interface MergedInfoPitfall {
  severity: 'critical' | 'warning' | 'tip';
  text: string;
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
