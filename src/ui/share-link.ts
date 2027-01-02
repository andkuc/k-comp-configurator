// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The project in the address bar (`#cfg=`): build the link, open the one the page came with, take it away again
import { decodeDocumentFromHashPayload, encodeShareDocumentWithShieldGuard } from '../core/document';
import { appBus } from '../store/bus';
import { openProject, serializeProjectDocument } from '../store/project';
import { NOT_OPENED, describeOpenProblem, type OpenOutcome } from './open-outcome';

const PREFIX = '#cfg=';

export interface ProjectShareLink {
  readonly url: string;
  readonly strippedShieldRouting: boolean;
}

const addressWithoutHash = (): string => window.location.href.split('#')[0];

function showInAddressBar(url: string): void {
  try {
    window.history.replaceState(null, '', url);
  } catch {
    // Browsers refuse a very long address, or many changes at once. The link itself is still copied or shared.
  }
}

/** Builds the link of the current project and puts it into the address bar. */
export async function buildShareLink(): Promise<ProjectShareLink> {
  const { encoded, strippedShieldRouting } = await encodeShareDocumentWithShieldGuard(serializeProjectDocument());
  const url = `${addressWithoutHash()}${PREFIX}${encoded}`;
  showInAddressBar(url);
  return { url, strippedShieldRouting };
}

/** Opens the link in the address bar, if there is one. A failure leaves the project alone. project-actions.ts tells the user what came of it (#93). */
export async function openShareLink(): Promise<OpenOutcome> {
  const { hash } = window.location;
  if (!hash.startsWith(PREFIX)) return NOT_OPENED;
  try {
    return await openProject(await decodeDocumentFromHashPayload(hash.slice(PREFIX.length)), { step: false });
  } catch (err) {
    console.warn('Invalid #cfg hash ignored:', err);
    return { ...NOT_OPENED, problem: describeOpenProblem(err, 'open.linkFailed') };
  }
}

/** *New design* takes the link of the old one out of the address, or a reload would bring that back. */
export function bindShareLink(): void {
  appBus.on('design:replaced', ({ reason }) => {
    if (reason === 'new' && window.location.hash.startsWith(PREFIX)) showInAddressBar(addressWithoutHash());
  });
}
