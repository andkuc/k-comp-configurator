// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Multi-Node Project Graph Store (Manages ProjectNode Map & InterNodeLink Topology)
import type { InterNodeLink, ProjectDocument, ProjectNode } from '../types';
import { DEFAULT_BOARD_ID, getBoardById } from '../boards';

const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function cloneNode(node: ProjectNode): ProjectNode {
  return {
    id: node.id,
    boardId: node.boardId,
    codeProfile: node.codeProfile,
    carrierId: node.carrierId,
    powerDistribution: node.powerDistribution,
    onboard: { ...node.onboard },
    ...(node.onboardVariants && Object.keys(node.onboardVariants).length ? { onboardVariants: { ...node.onboardVariants } } : {}),
    modules: node.modules.map((m) => ({
      ...m,
      pinMap: { ...m.pinMap },
      ...(m.supplyNets ? { supplyNets: { ...m.supplyNets } } : {}),
      ...(m.attachments ? { attachments: { ...m.attachments } } : {}),
      position: m.position ? { ...m.position } : null
    })),
    codeBlocks: node.codeBlocks.map((b) => ({
      type: b.type,
      config: { ...b.config }
    })),
    // The discrete circuit travels with its node like the shield (undo / redo, save, share link, auto-save; #71).
    ...(node.circuit ? { circuit: copyOf(node.circuit) } : {}),
    ...(node.shield ? { shield: copyOf(node.shield) } : {})
  };
}

function createEmptyNode(id: string, boardId: string = DEFAULT_BOARD_ID): ProjectNode {
  const board = getBoardById(boardId);
  return {
    id,
    boardId: board ? board.id : boardId,
    codeProfile: board ? board.defaultCodeProfile : 'generic-scaffold',
    carrierId: board?.carrier?.defaultEnabled ? board.carrier.id : null,
    powerDistribution: 'smart',
    onboard: {},
    modules: [],
    codeBlocks: []
  };
}

const nodeOrder: string[] = [];
const nodeMap = new Map<string, ProjectNode>();
let interNodeLinks: InterNodeLink[] = [];
let nextNodeSeq = 1;

export const nodeGraphStore = {
  listNodes(): ProjectNode[] {
    return nodeOrder
      .map((id) => nodeMap.get(id))
      .filter((n): n is ProjectNode => Boolean(n))
      .map(cloneNode);
  },

  getNode(nodeId: string): ProjectNode | null {
    const hit = nodeMap.get(nodeId);
    return hit ? cloneNode(hit) : null;
  },

  hasNode(nodeId: string): boolean {
    return nodeMap.has(nodeId);
  },

  upsertNode(node: ProjectNode): ProjectNode {
    const clean = cloneNode(node);
    if (!nodeMap.has(clean.id)) {
      nodeOrder.push(clean.id);
    }
    nodeMap.set(clean.id, clean);
    return cloneNode(clean);
  },

  addNode(boardId: string = DEFAULT_BOARD_ID, explicitId?: string): ProjectNode {
    let id = (explicitId || '').trim();
    if (!id) {
      do {
        id = `node_${nextNodeSeq++}`;
      } while (nodeMap.has(id));
    }
    const created = createEmptyNode(id, boardId);
    return this.upsertNode(created);
  },

  removeNode(nodeId: string): boolean {
    if (!nodeMap.has(nodeId) || nodeOrder.length <= 1) return false;
    nodeMap.delete(nodeId);
    const idx = nodeOrder.indexOf(nodeId);
    if (idx !== -1) nodeOrder.splice(idx, 1);
    interNodeLinks = interNodeLinks.filter((l) => l.fromNodeId !== nodeId && l.toNodeId !== nodeId);
    return true;
  },

  getLinks(): InterNodeLink[] {
    return interNodeLinks.map((l) => ({ ...l }));
  },

  setLinks(links: ReadonlyArray<InterNodeLink>): InterNodeLink[] {
    interNodeLinks = links.map((l) => ({ ...l }));
    return this.getLinks();
  },

  addLink(link: InterNodeLink): InterNodeLink {
    const clean = { ...link };
    const idx = interNodeLinks.findIndex((l) => l.id === clean.id);
    if (idx !== -1) interNodeLinks[idx] = clean;
    else interNodeLinks.push(clean);
    return { ...clean };
  },

  removeLink(linkId: string): boolean {
    const before = interNodeLinks.length;
    interNodeLinks = interNodeLinks.filter((l) => l.id !== linkId);
    return interNodeLinks.length !== before;
  },

  /** Hydrates the multi-node graph from a validated canonical ProjectDocument v1. */
  syncFromDocument(doc: Pick<ProjectDocument, 'nodes' | 'links'>): void {
    nodeOrder.length = 0;
    nodeMap.clear();
    for (const node of doc.nodes) {
      this.upsertNode(node);
    }
    interNodeLinks = (doc.links || []).map((l) => ({ ...l }));
  },

  /**
   * All nodes for a document, `active` in the place of its stored copy. A node that is not in the graph yet (a second one was
   * added before the first save) comes first, so that the primary node stays `nodes[0]`.
   */
  listNodesWith(active: ProjectNode): ProjectNode[] {
    const others = this.listNodes();
    return nodeMap.has(active.id) ? others.map((n) => (n.id === active.id ? active : n)) : [active, ...others];
  },

  reset(): void {
    nodeOrder.length = 0;
    nodeMap.clear();
    interNodeLinks = [];
    nextNodeSeq = 1;
  }
};
