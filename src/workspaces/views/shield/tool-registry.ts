// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Declarative 15-Tool Registry, Skill/Phase Filtering & Vertical Left Icon-Rail Renderer for Shield PCB Editor
import { html, type Html } from '../../../core/html';
import { listPartsFromHardware } from '../../../core/shield';
import type { ShieldDocument } from '../../../types';
import type { WorkspaceContext } from '../../types';
import {
  meetsShieldSkill,
  type ShieldSkillCapabilities,
  type ShieldSkillLevel
} from './skill-capabilities';

export type ShieldPhase = 'place' | 'route' | 'check' | 'fabricate';
export type ShieldToolGroup = 'edit' | 'copper' | 'draw' | 'measure';
export type ShieldToolMilestone = 'v1a' | 'v1b' | 'v2';

export type ShieldToolId =
  | 'select'
  | 'group'
  | 'rotate'
  | 'name'
  | 'value'
  | 'route'
  | 'ripup'
  | 'via'
  | 'polygon'
  | 'wire'
  | 'arc'
  | 'circle'
  | 'text'
  | 'svg'
  | 'ruler';

export interface ShieldToolDef {
  readonly id: ShieldToolId;
  readonly group: ShieldToolGroup;
  readonly labelKey: string;
  readonly shortcut: string;
  readonly minSkill: ShieldSkillLevel;
  readonly phases: ReadonlyArray<ShieldPhase>;
  readonly milestone: ShieldToolMilestone;
  readonly available: boolean;
  readonly iconSvg: Html;
}

const ICO_ATTRS = html`viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"`;

export const SHIELD_TOOLS: ReadonlyArray<ShieldToolDef> = [
  // Group 1: Edit
  {
    id: 'select',
    group: 'edit',
    labelKey: 'shield.toolMoveSelect',
    shortcut: 'S',
    minSkill: 'beginner',
    phases: ['place', 'route', 'check', 'fabricate'],
    milestone: 'v1a',
    available: true,
    iconSvg: html`<svg ${ICO_ATTRS}><path d="M4 3l9 6-4.2 1.2L7 14.5z"/></svg>`
  },
  {
    id: 'group',
    group: 'edit',
    labelKey: 'shield.toolGroup',
    shortcut: 'B',
    minSkill: 'intermediate',
    phases: ['place', 'route'],
    milestone: 'v1b',
    available: true,
    iconSvg: html`<svg ${ICO_ATTRS}><rect x="3" y="3" width="12" height="12" rx="1.5" stroke-dasharray="2.5 2"/><circle cx="7" cy="7" r="1.2" fill="currentColor"/><circle cx="11" cy="11" r="1.2" fill="currentColor"/></svg>`
  },
  {
    id: 'rotate',
    group: 'edit',
    labelKey: 'shield.toolRotate',
    shortcut: 'R',
    minSkill: 'beginner',
    phases: ['place'],
    milestone: 'v1a',
    available: true,
    iconSvg: html`<svg ${ICO_ATTRS}><path d="M13.5 6.5A5 5 0 1 0 14 10"/><path d="M13.5 3v3.5H10"/></svg>`
  },
  {
    id: 'name',
    group: 'edit',
    labelKey: 'shield.toolName',
    shortcut: 'N',
    minSkill: 'intermediate',
    phases: ['place', 'route'],
    milestone: 'v1b',
    available: true,
    iconSvg: html`<svg ${ICO_ATTRS}><path d="M3.5 13V5l5 8V5"/><path d="M11.5 13h3.5"/><path d="M11.5 9.5h2.5"/></svg>`
  },
  {
    id: 'value',
    group: 'edit',
    labelKey: 'shield.toolValue',
    shortcut: 'U',
    minSkill: 'intermediate',
    phases: ['place'],
    milestone: 'v1b',
    available: true,
    iconSvg: html`<svg ${ICO_ATTRS}><path d="M3 10h2.5l1.5-4 2 8 2-6 1.5 2H15"/></svg>`
  },

  // Group 2: Copper
  {
    id: 'route',
    group: 'copper',
    labelKey: 'shield.toolRoute',
    shortcut: 'W',
    minSkill: 'beginner',
    phases: ['route'],
    milestone: 'v1a',
    available: true,
    iconSvg: html`<svg ${ICO_ATTRS}><circle cx="4" cy="14" r="1.7"/><circle cx="14" cy="4" r="1.7"/><path d="M5.4 12.6L8 10h2l2.6-4.6"/></svg>`
  },
  {
    id: 'ripup',
    group: 'copper',
    labelKey: 'shield.toolRipup',
    shortcut: 'X',
    minSkill: 'beginner',
    phases: ['route'],
    milestone: 'v1b',
    available: true,
    iconSvg: html`<svg ${ICO_ATTRS}><path d="M3 14l4-4m4-4l4-3"/><path d="M6.5 6.5l5 5m0-5l-5 5"/></svg>`
  },
  {
    id: 'via',
    group: 'copper',
    labelKey: 'shield.toolVia',
    shortcut: 'V',
    minSkill: 'beginner',
    phases: ['route'],
    milestone: 'v1a',
    available: true,
    iconSvg: html`<svg ${ICO_ATTRS}><circle cx="9" cy="9" r="5"/><circle cx="9" cy="9" r="1.8"/></svg>`
  },
  {
    id: 'polygon',
    group: 'copper',
    labelKey: 'shield.toolPolygon',
    shortcut: 'P',
    minSkill: 'intermediate',
    phases: ['route', 'place'],
    milestone: 'v2',
    available: true,
    iconSvg: html`<svg ${ICO_ATTRS}><polygon points="4,4 14,3 15,12 9,15 3,11"/><path d="M6 9l5-4m-4 7l6-5" stroke-width="1.1"/></svg>`
  },

  // Group 3: Draw
  {
    id: 'wire',
    group: 'draw',
    labelKey: 'shield.toolWire',
    shortcut: 'L',
    minSkill: 'intermediate',
    phases: ['place', 'route'],
    milestone: 'v2',
    available: true,
    iconSvg: html`<svg ${ICO_ATTRS}><path d="M3.5 14.5L9 9l5.5-5.5"/><circle cx="3.5" cy="14.5" r="1.2" fill="currentColor"/><circle cx="14.5" cy="3.5" r="1.2" fill="currentColor"/></svg>`
  },
  {
    id: 'arc',
    group: 'draw',
    labelKey: 'shield.toolArc',
    shortcut: 'A',
    minSkill: 'intermediate',
    phases: ['place'],
    milestone: 'v2',
    available: true,
    iconSvg: html`<svg ${ICO_ATTRS}><path d="M4 14A10 10 0 0 1 14 4"/><circle cx="4" cy="14" r="1.2" fill="currentColor"/><circle cx="14" cy="4" r="1.2" fill="currentColor"/></svg>`
  },
  {
    id: 'circle',
    group: 'draw',
    labelKey: 'shield.toolCircle',
    shortcut: 'C',
    minSkill: 'intermediate',
    phases: ['place'],
    milestone: 'v2',
    available: true,
    iconSvg: html`<svg ${ICO_ATTRS}><circle cx="9" cy="9" r="5.5"/><circle cx="9" cy="9" r="1" fill="currentColor"/></svg>`
  },
  {
    id: 'text',
    group: 'draw',
    labelKey: 'shield.toolText',
    shortcut: 'T',
    minSkill: 'beginner',
    phases: ['place', 'fabricate'],
    milestone: 'v2',
    available: true,
    iconSvg: html`<svg ${ICO_ATTRS}><path d="M4 4.5h10M9 4.5v9.5M6.5 14h5"/></svg>`
  },
  {
    id: 'svg',
    group: 'draw',
    labelKey: 'shield.toolSvgLogo',
    shortcut: 'I',
    minSkill: 'intermediate',
    phases: ['place', 'fabricate'],
    milestone: 'v2',
    available: true,
    iconSvg: html`<svg ${ICO_ATTRS}><rect x="3" y="3" width="12" height="12" rx="1.8"/><circle cx="7" cy="7" r="1.3"/><path d="M4.5 13l3.2-3.2 2.2 2.2 2-2 2.6 3"/></svg>`
  },

  // Group 4: Measure
  {
    id: 'ruler',
    group: 'measure',
    labelKey: 'shield.toolRuler',
    shortcut: 'D',
    minSkill: 'beginner',
    phases: ['place', 'route', 'check'],
    milestone: 'v1b',
    available: true,
    iconSvg: html`<svg ${ICO_ATTRS}><path d="M3.5 12.5l9-9 2 2-9 9z"/><path d="M6.5 9.5l1.3 1.3M9 7l1.3 1.3"/></svg>`
  }
];

const TOOL_BY_ID: ReadonlyMap<ShieldToolId, ShieldToolDef> = new Map(
  SHIELD_TOOLS.map((tool) => [tool.id, tool])
);

export function getShieldToolDef(id: ShieldToolId): ShieldToolDef {
  return TOOL_BY_ID.get(id) || SHIELD_TOOLS[0];
}

export interface VisibleRailTool {
  readonly def: ShieldToolDef;
  readonly emphasized: boolean;
}

export function getVisibleToolsForRail(
  caps: ShieldSkillCapabilities,
  phase: ShieldPhase
): ReadonlyArray<VisibleRailTool> {
  const result: VisibleRailTool[] = [];
  for (const def of SHIELD_TOOLS) {
    if (!meetsShieldSkill(caps.level, def.minSkill)) continue;
    const inPhase = def.phases.includes(phase);
    if (caps.filterToolsByPhase && !inPhase) continue;
    result.push({ def, emphasized: inPhase });
  }
  return result;
}

export function renderShieldToolRailHtml(params: {
  activeTool: ShieldToolId;
  phase: ShieldPhase;
  bomOpen: boolean;
  doc: ShieldDocument | null;
  caps: ShieldSkillCapabilities;
  t: WorkspaceContext['t'];
}): Html {
  const { activeTool, phase, bomOpen, doc, caps, t } = params;
  const visible = getVisibleToolsForRail(caps, phase);

  let lastGroup: ShieldToolGroup | null = null;
  const toolButtons = visible
    .map(({ def, emphasized }) => {
      const sep = lastGroup && lastGroup !== def.group ? html`<span class="shield-rail-sep" aria-hidden="true"></span>` : '';
      lastGroup = def.group;
      const label = t(def.labelKey);
      const isActive = activeTool === def.id;
      const cls = [
        'shield-rail-btn',
        isActive ? 'active' : '',
        emphasized ? '' : 'is-phase-dim',
        !def.available ? 'is-upcoming' : ''
      ]
        .filter(Boolean)
        .join(' ');
      const title = def.available
        ? `${label} (${def.shortcut})`
        : `${label} (${def.shortcut}) · ${t('shield.toolUpcoming', { phase: def.milestone })}`;
      return html`${sep}<button type="button" class="${cls}" data-tool-mode="${def.id}" ${def.available ? '' : 'disabled'} title="${title}" aria-label="${label}" aria-pressed="${String(isActive)}">${def.iconSvg}</button>`;
    });

  const bomIcon = html`<svg ${ICO_ATTRS}><rect x="3" y="3.5" width="12" height="11" rx="1.5"/><path d="M6.5 7h5M6.5 10.5h5"/></svg>`;
  return html`
    <nav class="shield-tool-rail" data-scroll="tools" aria-label="${t('shield.toolsLabel')}">
      <button type="button" class="shield-rail-btn ${bomOpen ? 'active' : ''}" data-toggle-bom aria-expanded="${String(bomOpen)}" aria-label="${t('shield.toggleBomPanel')}: ${listPartsFromHardware(doc).length}" title="${t('shield.toggleBomPanel')}">
        ${bomIcon}
        <span class="shield-rail-count">${listPartsFromHardware(doc).length}</span>
      </button>
      <span class="shield-rail-sep" aria-hidden="true"></span>
      ${toolButtons}
    </nav>`;
}
