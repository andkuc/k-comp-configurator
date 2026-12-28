// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The project in the address bar (`#cfg=`): build the link, open the one the page came with, take it away again
import { ShareLinkError, decodeDocumentFromHashPayload, encodeShareDocumentWithShieldGuard, type ShareLinkFailure } from '../core/document';
import { t } from '../i18n/index';
import { appBus } from '../store/bus';
import { openProject, serializeProjectDocument } from '../store/project';

const PREFIX = '#cfg=';

export interface ProjectShareLink {
  readonly url: string;
  readonly strippedShieldRouting: boolean;
}

const addressWithoutHash = (): string => window.location.href.split('#')[0];

function showInAddressBar(url: string): void {
  try { window.history.replaceState(null, '', url); } catch (_) {}
}

/** Builds the link of the current project and puts it into the address bar. */
export async function buildShareLink(): Promise<ProjectShareLink> {
  const { encoded, strippedShieldRouting } = await encodeShareDocumentWithShieldGuard(serializeProjectDocument());
  const url = `${addressWithoutHash()}${PREFIX}${encoded}`;
  showInAddressBar(url);
  return { url, strippedShieldRouting };
}

/** `none`: the address has no share link. A failure leaves the project alone, project-actions.ts tells the user why (#93). */
export type ShareLinkOutcome = 'none' | 'loaded' | ShareLinkFailure;

export async function openShareLink(): Promise<ShareLinkOutcome> {
  const { hash } = window.location;
  if (!hash.startsWith(PREFIX)) return 'none';
  try {
    if (!await openProject(await decodeDocumentFromHashPayload(hash.slice(PREFIX.length)), { step: false })) return 'none';
    appBus.emit('ui:toast', { msg: t('toast.loadedShare') });
    return 'loaded';
  } catch (err) {
    console.warn('Invalid #cfg hash ignored:', err);
    return err instanceof ShareLinkError ? err.reason : 'damaged';
  }
}

/** *New design* takes the link of the old one out of the address, or a reload would bring that back. */
export function bindShareLink(): void {
  appBus.on('design:replaced', ({ reason }) => {
    if (reason === 'new' && window.location.hash.startsWith(PREFIX)) showInAddressBar(addressWithoutHash());
  });
}
