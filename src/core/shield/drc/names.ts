// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Names of pads, nets and layers in the findings of the coach (100% DOM-Free)
import { t } from '../../../i18n/index';
import type { CopperLayerId, ShieldDocument } from '../../../types';
import type { ResolvedPad } from '../routing/geom';

export const padLabel = (p: ResolvedPad): string => `${p.refDes}.${p.padName}`;
export const layerText = (layer: CopperLayerId): string => t(layer === 'F.Cu' ? 'shield.layerFCu' : 'shield.layerBCu');
export const netText = (doc: ShieldDocument, netId: string): string => doc.nets.find((n) => n.id === netId)?.label ?? netId.replace(/^NET_/, '');
