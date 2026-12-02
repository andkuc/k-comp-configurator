// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Strict TypeScript Contracts for the Optional, Clean-Eject AI Assistant Extension (100% DOM-Free)
import type { CodeBlockInstance, CodeProfileId, DriverSpec, LocalizedDriverEntry } from '../../types';
import type { DerivedWorkspace } from '../../store/bus';
import type { SkillLevelPreset } from '../../store/settings';

export type AiCapabilityMode = 'readonly';

export interface AiServerProfile {
  readonly id: string;
  readonly label: string;
  readonly baseUrl: string;
  readonly model: string;
  readonly stripThinking?: boolean;
}

export interface PendingAiUrlConfig {
  readonly baseUrl: string;
  readonly model?: string;
  readonly label?: string;
}

export interface AiContextSelection {
  hardware: boolean;
  apis: boolean;
  code: boolean;
  compiler: boolean;
  serial: boolean;
  customCode: boolean;
}

export interface AiExtensionState {
  readonly enabled: boolean;
  readonly capabilityMode: AiCapabilityMode;
  readonly profiles: ReadonlyArray<AiServerProfile>;
  readonly activeProfileId: string | null;
  readonly rememberToken: boolean;
  readonly hasToken: boolean;
  readonly contextSelection: Readonly<AiContextSelection>;
}

export interface AiCompileSnapshot {
  readonly ok: boolean;
  readonly boardId: string;
  readonly codeProfile: string;
  readonly sourceCode: string;
  readonly diagnostics: ReadonlyArray<{
    readonly severity: string;
    readonly file: string;
    readonly line: number;
    readonly message: string;
  }>;
  readonly error?: string;
  readonly timestampMs: number;
}

export interface AiPlacedModuleInfo {
  readonly instanceId: string;
  readonly compId: string;
  readonly name: string;
  readonly interfaceName: string;
  readonly i2cAddr?: string | null;
  readonly powerRail?: string | null;
  readonly pins: Readonly<Record<string, string>>;
  readonly driver?: DriverSpec | null;
  readonly driverL10n?: LocalizedDriverEntry | null;
}

export interface AiContextInput {
  readonly derived: DerivedWorkspace;
  readonly activeModules: ReadonlyArray<AiPlacedModuleInfo>;
  readonly onboardEnabled: ReadonlyArray<string>;
  readonly codeProfile: CodeProfileId;
  readonly codeBlocks: ReadonlyArray<CodeBlockInstance>;
  readonly generatedSketch: string;
  readonly skillPreset: SkillLevelPreset;
  readonly locale: string;
  readonly activeWorkspace: string;
  readonly projectName?: string;
  readonly compileSnapshot?: AiCompileSnapshot | null;
  readonly serialLines?: ReadonlyArray<string>;
  readonly customCode?: string;
  readonly selection: Readonly<AiContextSelection>;
}

export interface AiContextPacket {
  readonly systemInstruction: string;
  readonly contextMarkdown: string;
  readonly estimatedTokens: number;
  readonly sectionsIncluded: ReadonlyArray<string>;
}

export interface AiChatMessage {
  readonly id: string;
  readonly role: 'user' | 'assistant' | 'error';
  readonly content: string;
  readonly timestampMs: number;
  readonly streaming?: boolean;
  readonly contextTokens?: number;
}

export interface AiProbeResult {
  readonly online: boolean;
  readonly latencyMs?: number;
  readonly models: ReadonlyArray<string>;
  readonly authError?: boolean;
  readonly error?: string;
}

export type AiClientErrorCode = 'auth' | 'rate_limit' | 'network' | 'aborted' | 'http' | 'invalid';

export interface AiClientError {
  readonly code: AiClientErrorCode;
  readonly status?: number;
  readonly message: string;
}

export interface AiChatRequestMessage {
  readonly role: 'system' | 'user' | 'assistant';
  readonly content: string;
}

export interface AiStreamOptions {
  readonly profile: AiServerProfile;
  readonly token: string;
  readonly messages: ReadonlyArray<AiChatRequestMessage>;
  readonly signal?: AbortSignal;
  readonly fetchImpl?: typeof fetch;
  readonly maxTokens?: number;
  readonly temperature?: number;
  readonly onDelta?: (chunkText: string, fullText: string) => void;
}

export interface AiStreamResult {
  readonly ok: boolean;
  readonly content: string;
  readonly error?: AiClientError;
}
