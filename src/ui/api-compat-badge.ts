// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Driver-state badge of an API card (ƒx API drawer & component info) and the line for modules without an include
import { getDriverCompat, hasNoDriverYet } from '../core/code-profiles';
import { html, type Html } from '../core/html';
import { t } from '../i18n/index';
import type { BoardProfile } from '../types';

function compatBadge(cls: 'is-verified' | 'is-beta' | 'is-avr', label: string, title: string): Html {
  return html`<span class="api-compat-badge ${cls}" title="${title}">${label}</span>`;
}

/** Library line of a module without an include: it needs none, or there is none yet. */
export function noLibraryComment(compKey: string): string {
  return hasNoDriverYet(compKey) ? `// ${t('api.compatNoDriverTitle')}` : t('info.noLibComment');
}

/** Header of a card that is no include, e.g. "Standard ADC". Without a driver the badge says it all, in the UI language. */
export function buildPlainHeaderHtml(compKey: string, header: string): Html | null {
  return hasNoDriverYet(compKey) ? null : html`<span class="api-hdr-plain">${header}</span>`;
}

/** "Not supported yet" for a module without a driver, otherwise BETA for an unverified one. */
export function buildDriverStateBadgeHtml(compKey: string, verified: boolean): Html | null {
  if (hasNoDriverYet(compKey)) return compatBadge('is-beta', t('api.compatNoDriver'), t('api.compatNoDriverTitle'));
  return verified ? null : html`<span class="api-beta-badge" title="${t('api.betaHint')}">BETA</span>`;
}

/** Drawer badge: boards without an AVR also show how well the driver fits their MCU. */
export function buildDriverCompatBadgeHtml(compKey: string, verified: boolean, board: BoardProfile): Html | null {
  if (board.mcu.family === 'avr' || hasNoDriverYet(compKey)) return buildDriverStateBadgeHtml(compKey, verified);
  const compat = getDriverCompat(compKey, board);
  if (compat === 'avr-only') return compatBadge('is-avr', t('api.compatAvrOnly'), t('api.compatAvrOnlyTitle'));
  if (compat === 'portable-untested') return compatBadge('is-beta', t('api.compatUntested'), t('api.compatUntestedTitle'));
  return compatBadge('is-verified', t('api.compatVerified'), t('api.compatVerifiedTitle'));
}
