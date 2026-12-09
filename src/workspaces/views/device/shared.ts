// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shared types, host access contracts & pure helper utilities for Device Workspace submodules
import type { BoardProfile, BoardResetStrategyId } from '../../../types';
import { isWebHidAvailable, isWebSerialAvailable } from '../../../services';
import type { DerivedWorkspace } from '../../../store/bus';
import type { WorkspaceContext } from '../../types';

export type DeviceViewMode = 'monitor' | 'split' | 'plotter';

export type AutoResetSupportReason =
  | 'supported-webhid'
  | 'supported-cdc'
  | 'unsupported-no-webserial'
  | 'unsupported-no-webhid'
  | 'unsupported-board';

export interface AutoResetCapabilityInfo {
  readonly supported: boolean;
  readonly reason: AutoResetSupportReason;
  readonly requiresWebHid: boolean;
  readonly primaryStrategy: BoardResetStrategyId | null;
}

export function evaluateAutoResetSupport(
  board: BoardProfile,
  caps?: { webSerial: boolean; webHid: boolean }
): AutoResetCapabilityInfo {
  const webSerial = caps ? caps.webSerial : isWebSerialAvailable();
  const webHid = caps ? caps.webHid : isWebHidAvailable();
  const chain = board.flashProfile?.resetChain ?? [];
  const primaryAuto = chain.find((s) => s !== 'manual') ?? null;

  if (!primaryAuto) {
    return { supported: false, reason: 'unsupported-board', requiresWebHid: false, primaryStrategy: null };
  }
  const requiresWebHid = primaryAuto === 'mcp2221-webhid';
  if (!webSerial) {
    return { supported: false, reason: 'unsupported-no-webserial', requiresWebHid, primaryStrategy: primaryAuto };
  }
  if (requiresWebHid) {
    if (!webHid) {
      return { supported: false, reason: 'unsupported-no-webhid', requiresWebHid: true, primaryStrategy: primaryAuto };
    }
    return { supported: true, reason: 'supported-webhid', requiresWebHid: true, primaryStrategy: primaryAuto };
  }
  return { supported: true, reason: 'supported-cdc', requiresWebHid: false, primaryStrategy: primaryAuto };
}

export interface DeviceViewHostContext {
  getHost(): HTMLElement | null;
  getContext(): WorkspaceContext | null;
  getDerived(): DerivedWorkspace | null;
  updateLiveDom(): void;
}

export function extractSketchLibraries(source: string): string[] {
  const libs = new Set<string>();
  const re = /^\s*#include\s*<([^>]+)>/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source)) !== null) {
    const hdr = m[1].trim();
    if (hdr) libs.add(hdr);
  }
  return Array.from(libs).sort();
}

export function formatByteCount(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export function triggerDownload(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function triggerDataUrlDownload(filename: string, dataUrl: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  a.click();
}

export function triggerBinaryDownload(filename: string, data: Uint8Array, mime = 'application/octet-stream'): void {
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const blob = new Blob([copy], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function formatExternalProgrammerCli(board: BoardProfile, filename?: string): string {
  const template = board.flashProfile?.cliHint || '';
  if (!template) return '';
  const targetFile = filename || board.compile?.outputFilename || `${board.id}.hex`;
  return template.replaceAll('{file}', targetFile);
}
