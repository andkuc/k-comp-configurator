// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless Workbench State & the helpers around it. Every import of this module counts against [STATE-RATCHET], so a new
// helper that needs no state gets a module of its own, like ./html, ./net-meta and ./svg-asset.
import { BASE_VB } from './constants';
import type { BoardOnboardPeripheral, CatalogGroupMode, WorkbenchState } from '../types';
import { DEFAULT_BOARD_ID, getActiveBoard } from '../boards';
import { createEmptyProposal } from './proposal';
import { fetchSvgAssetText } from './svg-asset';

export const state: WorkbenchState = {
  boardId: DEFAULT_BOARD_ID,
  codeProfile: 'board-driver-cpp',
  carrierEnabled: false,
  catalog: null,
  boardSvgEl: null,
  projectName: '',
  proposal: createEmptyProposal(),
  printModalTab: 'labsheet',
  theme: 'dark',
  hoveredNet: null,
  svgCache: new Map(),
  onboard: {},
  onboardVariants: {},
  active: [],
  placedEntries: [],
  breadboardRails: [],
  carrierFeeders: [],
  carrierWireMap: {},
  focusedId: null,
  search: '',
  groupMode: 'topic',
  category: 'All',
  wireMode: 'smart',
  powerRailMode: 'smart',
  snapToGrid: true,
  undoStack: [],
  redoStack: [],
  nextInst: 1,
  vb: { ...BASE_VB },
  panning: null,
  touchPointers: new Map(),
  pinch: null,
  resizingSidebar: false,
  resizingInspector: false,
  resizingApi: false,
  sidebarCollapsed: false,
  inspectorCollapsed: false,
  pinFilter: 'all',
  wiringSubTab: 'modules',
  pinLegendCollapsed: false,
  hoveredHwId: null,
  collapsedPinGroups: new Set(),
  bootComplete: false,
  autoSaveEnabled: false,
  latestSketch: '',
  codeBlocks: [],
  circuit: null,
  shield: null,
  nextBlockInst: 1,
  codeHints: true,
  editingBlockId: null,
  openBlockInfo: null,
  apiDrawerOpen: false,
  apiShowAll: false,
  apiSearch: '',
  apiExpandedKey: null,
  openInfoCompId: null,
  suppressClick: false,
  dragComp: null,
  rotateComp: null,
  dragWire: null,
  dragWireSeg: null,
  toastTimer: null
};

export function isCatalogGroupMode(val: unknown): val is CatalogGroupMode {
  return val === 'topic' || val === 'bus';
}

export function isLightTheme(): boolean {
  return state.theme === 'light';
}

export function getCleanProjectName(): string {
  return (state.projectName || '').trim();
}

export function getProjectSlug(fallback: string = getActiveBoard().id): string {
  const clean = getCleanProjectName()
    .toLowerCase()
    .replace(/[ä]/g, 'ae').replace(/[ö]/g, 'oe').replace(/[ü]/g, 'ue').replace(/[ß]/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || fallback;
}

export async function loadComponentSvg(svgFile: string): Promise<SVGElement | undefined> {
  if (state.svgCache.has(svgFile)) return state.svgCache.get(svgFile);
  const svgText = await fetchSvgAssetText(svgFile);
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const el = doc.documentElement as unknown as SVGElement;
  state.svgCache.set(svgFile, el);
  return el;
}

export function getActiveOnboardDefs(): BoardOnboardPeripheral[] {
  return getActiveBoard().onboardPeripherals || [];
}

export function formatRamAmount(bytes: number, totalBytes: number): { usedStr: string; totalStr: string } {
  if (totalBytes >= 16384) {
    return {
      usedStr: `${(bytes / 1024).toFixed(1)} KB`,
      totalStr: `${Math.round(totalBytes / 1024)} KB`
    };
  }
  return {
    usedStr: `${bytes} B`,
    totalStr: `${totalBytes} B`
  };
}
