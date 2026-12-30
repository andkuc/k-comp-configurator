// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// A whole project (`kcomp-project/1`), field by field: the one place that decides what may come in from a file, a share link or
// a draft (#211)
import {
  PATTERN_IDS,
  type InterNodeLink,
  type PinAttachment,
  type PlacedModuleRecord,
  type ProjectDocument,
  type ProjectNode,
  type ProjectProposal,
  type ProposalWorkPackage,
  type WireWaypoint
} from '../../types';
import { CIRCUIT_FORMAT } from './circuit-format';
import { FormatError, choice, exactly, filledList, flag, i2cAddress, id, list, number, object, oneOf, optional, orNull, record, text, value, variants, type Shape } from './shape';
import { SHIELD_FORMAT } from './shield-format';

export const PROJECT_SCHEMA_ID = 'kcomp-project/1' as const;

type Attached<K extends PinAttachment['kind']> = Extract<PinAttachment, { kind: K }>;

const ATTACHMENT = variants<PinAttachment, 'kind'>('kind', {
  'board-pin': object<Attached<'board-pin'>>({ kind: exactly('board-pin') }),
  'board-breadboard': object<Attached<'board-breadboard'>>({ kind: exactly('board-breadboard'), forceRail: exactly(true) }),
  'carrier-row': object<Attached<'carrier-row'>>({ kind: exactly('carrier-row'), holeIndex: optional(number()) }),
  'carrier-rail': object<Attached<'carrier-rail'>>({ kind: exactly('carrier-rail'), railId: id(), holeIndex: optional(number()) })
});

const MODULE = object<PlacedModuleRecord>({
  compId: id(),
  i2cHeader: optional(orNull(id())),
  i2cAddrOverride: optional(orNull(i2cAddress())),
  pinMap: record(orNull(id())),
  supplyNets: optional(record(id())),
  attachments: optional(record(ATTACHMENT)),
  wireWaypoints: optional(record(list(object<WireWaypoint>({ x: number(), y: number() })))),
  position: optional(orNull(object<NonNullable<PlacedModuleRecord['position']>>({ x: number(), y: number(), w: optional(number()), h: optional(number()) }))),
  rotation: optional(number())
});

const NODE = object<ProjectNode>({
  id: id(),
  boardId: id(),
  codeProfile: choice({
    'board-driver-cpp': true, 'generic-scaffold': true, 'micropython-esp32': true, 'kcomp-portable': true, 'oss-standard': true, 'bare-metal': true, 'python-node': true
  }),
  carrierId: orNull(id()),
  powerDistribution: choice({ smart: true, rail: true }),
  onboard: record(flag()),
  onboardVariants: optional(record(id())),
  modules: list(MODULE),
  codeBlocks: list(object<ProjectNode['codeBlocks'][number]>({ type: oneOf(PATTERN_IDS), config: record(value()) })),
  circuit: optional(orNull(CIRCUIT_FORMAT)),
  shield: optional(orNull(SHIELD_FORMAT))
});

const PROPOSAL = object<ProjectProposal>({
  schoolYear: text(),
  className: text(),
  teamName: text(),
  date: text(),
  student1: text(),
  student2: text(),
  slogan: text(),
  userStories: text(),
  functionalScope: text(),
  boardMods: text(),
  workPackages: list(object<ProposalWorkPackage>({ goal: text(), hours: text(), who: text() })),
  includeGrading: flag()
});

export const PROJECT_FORMAT: Shape<ProjectDocument> = object<ProjectDocument>({
  schema: exactly(PROJECT_SCHEMA_ID),
  appVersion: text(),
  name: text(),
  nodes: filledList(NODE),
  links: list(object<InterNodeLink>({
    id: id(),
    fromNodeId: id(),
    toNodeId: id(),
    bus: choice({ uart: true, i2c: true, usb: true, wifi: true }),
    label: optional(text())
  })),
  proposal: optional(PROPOSAL),
  uiPrefs: object<ProjectDocument['uiPrefs']>({
    wireMode: choice({ smart: true, curved: true }),
    snapToGrid: flag(),
    codeHints: flag()
  }),
  meta: optional(object<NonNullable<ProjectDocument['meta']>>({ generator: text(), author: text(), source: text() }))
});

/** Circuit and Shield are made for the pins of one board, so both belong to the board of their node. */
function requireOneBoard({ boardId, circuit, shield }: ProjectNode, place: string): void {
  for (const [field, part] of Object.entries({ circuit, shield })) {
    if (part && part.boardId !== boardId) throw new FormatError(`${place}.${field}.boardId`, 'choice', [boardId]);
  }
}

/** The document in this value, as a copy in which every field has its type. Throws a `FormatError` that names the first field without. */
export function readProject(raw: unknown): ProjectDocument {
  const doc = PROJECT_FORMAT.read(raw, '');
  doc.nodes.forEach((node, i) => requireOneBoard(node, `nodes[${i}]`));
  return doc;
}
