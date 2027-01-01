// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// A second, simple look at what parts join: with every switch in one position, only nets and contacts are left. Tests compare the app with it
import type { CircuitPartInstance } from '../../types';

export type Contact = readonly [from: string | undefined, to: string | undefined];

/** What a part joins in one of its two positions: both ways, or only from the first net to the second. */
export function contactsOf({ partDefId, pinNets: p }: CircuitPartInstance, at: 0 | 1): ReadonlyArray<Contact> {
  const both = (a?: string, b?: string): Contact[] => [[a, b], [b, a]];
  if (partDefId === 'fuse') return both(p['1'], p['2']);
  if (partDefId === 'diode') return [[p.A, p.K]];
  if (partDefId === 'switch') return both(p['2'], at ? p['3'] : p['1']);
  if (partDefId === 'relay') return both(p.COM, at ? p.NO : p.NC);
  if (at === 0) return [];
  return partDefId === 'button' ? both(p['1'], p['2']) : partDefId === 'nmos' ? [[p.D, p.S]] : [];
}

/** The contacts of all parts of these kinds that have no positions. */
export const fixedContacts = (parts: ReadonlyArray<CircuitPartInstance>, ...kinds: ReadonlyArray<'fuse' | 'diode'>): Contact[] =>
  parts.filter((p) => kinds.some((kind) => kind === p.partDefId)).flatMap((p) => contactsOf(p, 0));

/** The contacts of all slide switches, once for every way to set them. */
export function slideSettings(parts: ReadonlyArray<CircuitPartInstance>): Contact[][] {
  const slides = parts.filter((p) => p.partDefId === 'switch');
  return Array.from({ length: 2 ** slides.length }, (_, n) => slides.flatMap((p, i) => contactsOf(p, ((n >> i) & 1) as 0 | 1)));
}

/** All nets the current reaches from `start`. Behind `home` it does not go on. */
export function netsFrom(start: string, contacts: ReadonlyArray<Contact>, home = 'NET_GND'): Set<string> {
  const seen = new Set([start]);
  for (const net of seen) if (net !== home) for (const [a, b] of contacts) if (a === net && b) seen.add(b);
  return seen;
}
