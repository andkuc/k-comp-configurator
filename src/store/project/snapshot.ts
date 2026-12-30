// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The project as a document (.kcomp.json, share link, draft) and as content to compare and to keep for undo
import { boardOf, carrierOf } from '../../boards';
import { normalizeCodeProfile } from '../../core/code-profiles';
import { APP_VERSION, CONFIGURATOR_REPO_URL, COPYRIGHT_AUTHOR } from '../../core/constants';
import { PROJECT_SCHEMA_ID } from '../../core/format/project-format';
import { project } from '../project-state';
import { cloneProposal, hasProposalContent } from '../../core/proposal';
import { getCleanProjectName, getProjectSlug } from '../../core/project-name';
import type { EditableInstance, InterNodeLink, PlacedModuleRecord, ProjectDocument, ProjectNode, ProjectPart, ProjectProposal, ShieldDocument } from '../../types';
import { nodeGraphStore } from '../nodes';
import { uiSessionStore } from '../ui-session';

const round = (value: number, digits: number): number => Math.round(value * 10 ** digits) / 10 ** digits;

function toRecord(inst: EditableInstance): PlacedModuleRecord {
  const { supplyNets, attachments, wireWaypoints, customPos } = inst;
  const paths = Object.entries(wireWaypoints ?? {}).filter(([, points]) => points.length > 0);
  return {
    compId: inst.compId,
    i2cHeader: inst.i2cHeader || null,
    ...(inst.i2cAddrOverride ? { i2cAddrOverride: inst.i2cAddrOverride } : {}),
    pinMap: { ...inst.pinMap },
    ...(supplyNets && Object.keys(supplyNets).length ? { supplyNets: { ...supplyNets } } : {}),
    ...(attachments && Object.keys(attachments).length ? { attachments: { ...attachments } } : {}),
    ...(paths.length
      ? { wireWaypoints: Object.fromEntries(paths.map(([pin, points]) => [pin, points.map((p) => ({ x: round(p.x, 1), y: round(p.y, 1) }))])) }
      : {}),
    position: customPos
      ? {
          x: round(customPos.x, 0),
          y: round(customPos.y, 0),
          ...(customPos.w ? { w: round(customPos.w, 0) } : {}),
          ...(customPos.h ? { h: round(customPos.h, 0) } : {})
        }
      : null,
    rotation: inst.rotation || 0
  };
}

function activeNode(): ProjectNode {
  const board = boardOf(project);
  const variants = Object.fromEntries(board.onboardPeripherals.flatMap((ob) => {
    const chosen = project.onboardVariants[ob.id];
    return ob.modeVariants?.some((v) => v.id === chosen) ? [[ob.id, chosen]] : [];
  }));
  return {
    id: uiSessionStore.getActiveNodeId(),
    boardId: board.id,
    codeProfile: normalizeCodeProfile(project.codeProfile, board),
    carrierId: carrierOf(project)?.id ?? null,
    powerDistribution: project.powerRailMode,
    onboard: { ...project.onboard },
    ...(Object.keys(variants).length ? { onboardVariants: variants } : {}),
    modules: project.active.map(toRecord),
    codeBlocks: project.codeBlocks.map((b) => ({ type: b.type, config: { ...b.config } })),
    ...(project.circuit?.boardId === board.id ? { circuit: project.circuit } : {}),
    ...(project.shield?.boardId === board.id ? { shield: project.shield } : {})
  };
}

export function serializeProjectDocument(): ProjectDocument {
  return {
    schema: PROJECT_SCHEMA_ID,
    appVersion: APP_VERSION,
    name: getCleanProjectName(project),
    nodes: nodeGraphStore.listNodesWith(activeNode()),
    links: nodeGraphStore.getLinks(),
    ...(hasProposalContent(project.proposal) ? { proposal: cloneProposal(project.proposal) } : {}),
    uiPrefs: { wireMode: project.wireMode, snapToGrid: project.snapToGrid, codeHints: project.codeHints }
  };
}

export function buildProjectExportDocument(): ProjectDocument {
  return {
    ...serializeProjectDocument(),
    meta: {
      generator: 'K-Comp Configurator',
      author: COPYRIGHT_AUTHOR,
      source: CONFIGURATOR_REPO_URL
    }
  };
}

export function getProjectExportFilename(): string {
  return `${getProjectSlug(project, `${project.boardId}-project`)}.kcomp.json`;
}

/** Whether somebody worked on this Shield. Opening the tab alone puts one there with the headers and holes of the board. */
function hasShieldWork(doc: ShieldDocument): boolean {
  return doc.parts.some((p) => !p.locked) || doc.traces.length > 0 || doc.vias.length > 0 || doc.zones.length > 0 || doc.graphics.length > 0
    || doc.outline.baseRectUm !== undefined || doc.outline.mode === 'custom-edge-cuts';
}

function nodeHasHardware({ modules, circuit, shield }: ProjectNode): boolean {
  return Boolean(modules.length || circuit?.parts.length || circuit?.customParts?.length || (shield && hasShieldWork(shield)));
}

/** Modules, circuit parts or a Shield somebody worked on: what a switch to another board throws away. */
export const hasHardware = (): boolean => nodeHasHardware(activeNode());

/** Nothing worth a draft: the start page of the app. */
export function isEmptyProject(doc: ProjectDocument): boolean {
  const [node] = doc.nodes;
  return doc.nodes.length <= 1 && !nodeHasHardware(node) && !node.codeBlocks.length && !Object.values(node.onboard).some(Boolean) && !doc.name && !doc.proposal;
}

export const PROJECT_PARTS: ReadonlyArray<ProjectPart> = ['design', 'texts', 'view'];

export interface DesignContent {
  readonly activeNodeId: string;
  readonly nodes: ProjectNode[];
  readonly links: InterNodeLink[];
}
export interface TextsContent {
  readonly name: string;
  readonly proposal?: ProjectProposal;
}
export type ViewContent = ProjectDocument['uiPrefs'];

/** Each part as JSON: two contents are the same when the strings are. */
export type ProjectContent = Readonly<Record<ProjectPart, string>>;

export function readContent(): ProjectContent {
  const { nodes, links, name, proposal, uiPrefs } = serializeProjectDocument();
  const design: DesignContent = { activeNodeId: uiSessionStore.getActiveNodeId(), nodes, links };
  const texts: TextsContent = { name, proposal };
  return { design: JSON.stringify(design), texts: JSON.stringify(texts), view: JSON.stringify(uiPrefs) };
}
