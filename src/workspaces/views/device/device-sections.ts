// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Device Sections (#94): which panes the bottom-nav section shows at which window size. Pure; the view applies the result.
import type { SizeClass } from '../../../ui/layout/breakpoints';
import type { DeviceViewMode } from './shared';

/** Bottom-nav sections below the desktop width, as declared in `registry.ts`. */
export const DEVICE_SECTIONS = ['monitor', 'plotter', 'flash'] as const;
export type DeviceSection = (typeof DEVICE_SECTIONS)[number];

/** What the body grid shows (`mode-*` class): a desktop view mode, or the flash tools with the log below them. */
export type DeviceLayout = DeviceViewMode | 'flash';

export interface DeviceLayoutInput {
  size: SizeClass;
  /** Phone in landscape: no height for two stacked panes. */
  short: boolean;
  section: DeviceSection;
  /** The desktop's own view switch; the sections never change it. */
  desktopMode: DeviceViewMode;
}

export function isDeviceSection(id: string): id is DeviceSection {
  return (DEVICE_SECTIONS as readonly string[]).includes(id);
}

/** On medium widths "Monitor" keeps the plotter below the log, as long as the window is tall enough for both. */
export function resolveDeviceLayout({ size, short, section, desktopMode }: DeviceLayoutInput): DeviceLayout {
  if (size === 'expanded') return desktopMode;
  return section === 'monitor' && size === 'medium' && !short ? 'split' : section;
}

/** The section that comes closest to a desktop view mode, for a window that gets narrower later. */
export function sectionForViewMode(mode: DeviceViewMode): DeviceSection {
  return mode === 'split' ? 'monitor' : mode;
}
