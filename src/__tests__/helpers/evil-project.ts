// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Projects that try to break out of the place where a text is shown (#211)
import { PROJECT_FORMAT } from '../../core/format/project-format';
import type { ProjectDocument } from '../../types';
import { placesOf, withValueAt } from './format-walk';

/** An element nobody else uses: where the page has one, a text of the project became markup. */
export const EVIL_TAG = 'evil-mark';

/** Leaves an attribute, with quotes or without, and every element whose content is only text; tells which field it came from. */
export const evilMarkup = (field: string): string => ` '"></textarea></title></style></script><${EVIL_TAG} title="${field}">`;

/** The project with another text in every field that may hold any: `make` gets the name of the field. */
export function withTexts(project: ProjectDocument, make: (field: string) => string): ProjectDocument {
  return placesOf(PROJECT_FORMAT, project)
    .filter(({ info, value }) => info.kind === 'text' || (info.kind === 'value' && typeof value === 'string'))
    .reduce((doc, { keys, field }) => withValueAt(doc, keys, make(field)), project);
}

/** The fields whose text became markup in this document or picture. */
export const evilIn = (root: ParentNode): string[] => [...new Set([...root.querySelectorAll(EVIL_TAG)].map((el) => el.getAttribute('title') ?? '?'))];

export const evilInHtml = (html: string): string[] => evilIn(new DOMParser().parseFromString(html, 'text/html'));

export function evilInSvg(svg: string): string[] {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const broken = doc.querySelector('parsererror');
  return broken ? [`no XML: ${broken.textContent ?? ''}`] : evilIn(doc);
}
