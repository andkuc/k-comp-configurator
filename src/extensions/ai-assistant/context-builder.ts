// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Live Workspace Context Packer & Skill-Preset-Adaptive System Prompt Builder (100% DOM-Free)
import type {
  AiCapabilityMode,
  AiContextInput,
  AiContextPacket,
  AiPlacedModuleInfo
} from './types';
import type { SkillLevelPreset } from '../../store/settings';

const MAX_SKETCH_CHARS = 4500;
const MAX_CUSTOM_CODE_CHARS = 5000;
const MAX_SERIAL_LINES = 30;
const MAX_SERIAL_CHARS = 1800;

export function estimateTokens(text: string): number {
  const clean = String(text || '');
  return clean.length === 0 ? 0 : Math.ceil(clean.length / 4);
}

function truncateMiddleOrTail(text: string, maxChars: number, note: string): string {
  const clean = String(text || '').trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars)}\n${note}`;
}

export function buildSystemInstruction(
  preset: SkillLevelPreset,
  locale: string,
  capabilityMode: AiCapabilityMode = 'readonly'
): string {
  const langName = locale === 'de' ? 'Deutsch' : locale === 'sq' ? 'Shqip' : 'English';
  const roleGuidance =
    preset === 'beginner'
      ? 'Skill level: BEGINNER. Act as a patient Socratic coach: explain hardware/code causes simply, recommend matching Structure Patterns, ask a guiding question when helpful, and limit code snippets to short illustrative excerpts (<= 15 lines) instead of dumping complete solutions.'
      : preset === 'intermediate'
        ? 'Skill level: INTERMEDIATE. Act as a structured development partner: help with program architecture, non-blocking state machines/timers, targeted functions, and systematic debugging while keeping code clear and understandable.'
        : 'Skill level: PROFESSIONAL. Act as a concise embedded engineering partner: be direct, technically precise, and highlight memory, timer, bus, and timing trade-offs without fluff.';

  const modeNote =
    capabilityMode === 'readonly'
      ? 'You are in READ-ONLY advisory mode: never claim you modified the wiring or files directly; provide clear explanations and copyable snippets that the student can verify with Compiler Verify and the @KTEST self-test.'
      : 'Provide clear, reviewable suggestions only.';

  return [
    `Respond in ${langName} unless the student asks in another language.`,
    roleGuidance,
    modeNote,
    'Strict accuracy rules: Use ONLY the board pins, module wiring, warnings, and kcomp_*.h / code-profile APIs provided in the K-Comp Live Context or verified knowledge base. Never invent undocumented functions, headers, or pins. Respect real hardware limits (ATmega328P 2048 B SRAM & 5 V logic; ESP32-S3 3.3 V logic, strapping pins, ADC2/Wi-Fi conflicts; non-blocking update*() loop contracts).'
  ].join('\n');
}

function formatModuleLine(mod: AiPlacedModuleInfo): string {
  const pinPairs = Object.entries(mod.pins)
    .filter(([, target]) => Boolean(target))
    .map(([role, target]) => `${role}=${target}`)
    .join(', ');
  const extras: string[] = [];
  if (mod.interfaceName) extras.push(mod.interfaceName);
  if (mod.i2cAddr) extras.push(`I2C ${mod.i2cAddr}`);
  if (mod.powerRail) extras.push(`rail ${mod.powerRail}`);
  const meta = extras.length > 0 ? ` (${extras.join(', ')})` : '';
  return `- **${mod.name}** [\`${mod.compId}\`]${meta}${pinPairs ? ` -> ${pinPairs}` : ''}`;
}

function formatDriverApiBlock(mod: AiPlacedModuleInfo): string | null {
  const drv = mod.driver;
  if (!drv) return null;
  const lines: string[] = [];
  const card = drv.cardinality?.maxInstances === 1 ? 'singleton' : `max=${drv.cardinality?.maxInstances ?? 'multi'}`;
  const loopStr = drv.loopContract?.required
    ? ` | LOOP REQUIRED: ${drv.loopContract.updateFn || 'update*()'} <= ${drv.loopContract.maxPeriodMs ?? '?'}ms`
    : '';
  lines.push(`- \`#include <${drv.entrypoint}>\` (\`${mod.compId}\`, ${card}${loopStr})`);

  const fns = drv.api?.functions || [];
  if (fns.length > 0) {
    lines.push(`  - API: ${fns.map((f) => `\`${f.sig}\``).join('; ')}`);
  }
  const macros = (drv.api?.macros || []).slice(0, 8);
  if (macros.length > 0) {
    lines.push(`  - Macros: ${macros.map((m) => `\`${m}\``).join(', ')}`);
  }
  const pitfalls = (mod.driverL10n?.pitfalls || []).slice(0, 3);
  for (const p of pitfalls) {
    lines.push(`  - Pitfall [${p.severity}]: ${p.text}`);
  }
  return lines.join('\n');
}

export function buildAiContextPacket(input: AiContextInput): AiContextPacket {
  const sel = input.selection;
  const sectionsIncluded: string[] = [];
  const blocks: string[] = [];

  const board = input.derived.board;
  blocks.push(
    [
      '## K-Comp Live Workspace Context',
      `- Project: ${input.projectName?.trim() || 'Untitled'} | Active Tab: ${input.activeWorkspace} | Locale: ${input.locale} | Skill: ${input.skillPreset}`,
      `- Board: **${board.name}** (\`${board.id}\`, MCU \`${board.mcu.id}\`, ${board.electrical.logicVoltage} V, SRAM est. ${input.derived.sram.used}/${input.derived.sram.total} B, USB est. ${input.derived.usbCurrent.total}/${board.electrical.usbMaxMa} mA)`,
      `- Code Profile: \`${input.codeProfile}\``
    ].join('\n')
  );

  if (sel.hardware) {
    sectionsIncluded.push('hardware');
    const hwLines: string[] = ['### Hardware, Wiring & Warnings'];
    if (input.onboardEnabled.length > 0) {
      hwLines.push(`- Onboard enabled: ${input.onboardEnabled.join(', ')}`);
    }
    const activeDips = input.derived.dipStates.filter((d) => d.on).map((d) => `SW${d.id}=${d.name}`);
    if (activeDips.length > 0) {
      hwLines.push(`- DIP S1 ON: ${activeDips.join(', ')}`);
    }
    const uartKeys = Object.entries(input.derived.uartAssignments || {});
    if (uartKeys.length > 0) {
      hwLines.push(`- UART assignments: ${uartKeys.map(([k, v]) => `${k}:${v.shortTag}(${v.serialObj}@${v.baud})`).join(', ')}`);
    }

    if (input.activeModules.length > 0) {
      hwLines.push('#### Wired Modules');
      for (const mod of input.activeModules) {
        hwLines.push(formatModuleLine(mod));
      }
    } else {
      hwLines.push('- No external modules placed yet.');
    }

    if (input.derived.warnings.length > 0) {
      hwLines.push(`#### Active Constraint Warnings (${input.derived.warnings.length})`);
      for (const w of input.derived.warnings.slice(0, 10)) {
        const tag = w.critical ? 'CRITICAL' : w.advisory ? 'ADVISORY' : 'WARN';
        hwLines.push(`- [${tag}] ${w.text}`);
      }
    } else {
      hwLines.push('- Active warnings: none (0).');
    }
    blocks.push(hwLines.join('\n'));
  }

  if (sel.apis && input.activeModules.length > 0) {
    const seenHeaders = new Set<string>();
    const apiLines: string[] = ['### Exact Driver APIs & Pitfalls (Placed Modules Only)'];
    let added = 0;
    for (const mod of input.activeModules) {
      if (!mod.driver || seenHeaders.has(mod.driver.entrypoint)) continue;
      seenHeaders.add(mod.driver.entrypoint);
      const formatted = formatDriverApiBlock(mod);
      if (formatted) {
        apiLines.push(formatted);
        added++;
      }
    }
    if (added > 0) {
      sectionsIncluded.push('apis');
      blocks.push(apiLines.join('\n'));
    }
  }

  if (sel.code) {
    sectionsIncluded.push('code');
    const codeLines: string[] = ['### Structure Patterns & Generated Code'];
    if (input.codeBlocks.length > 0) {
      const patList = input.codeBlocks
        .map((b) => `${b.type}(${Object.entries(b.config || {}).map(([k, v]) => `${k}=${String(v)}`).join(', ')})`)
        .join('; ');
      codeLines.push(`- Active Structure Patterns: ${patList}`);
    } else {
      codeLines.push('- Active Structure Patterns: none');
    }
    const sketch = truncateMiddleOrTail(
      input.generatedSketch,
      MAX_SKETCH_CHARS,
      '// ... [truncated for context budget]'
    );
    const fenceLang = input.codeProfile === 'micropython-esp32' ? 'python' : 'cpp';
    if (sketch) {
      codeLines.push(`\`\`\`${fenceLang}\n${sketch}\n\`\`\``);
    }
    blocks.push(codeLines.join('\n'));
  }

  if (sel.compiler && input.compileSnapshot) {
    sectionsIncluded.push('compiler');
    const cs = input.compileSnapshot;
    const compLines: string[] = [
      `### Latest Compiler Result (${cs.ok ? 'OK' : 'FAILED'} on \`${cs.boardId}\`)`
    ];
    if (cs.error) compLines.push(`- Error: ${cs.error}`);
    if (cs.diagnostics.length > 0) {
      for (const d of cs.diagnostics.slice(0, 15)) {
        compLines.push(`- [${d.severity.toUpperCase()}] ${d.file}:${d.line}: ${d.message}`);
      }
    } else if (cs.ok) {
      compLines.push('- 0 diagnostics.');
    }
    blocks.push(compLines.join('\n'));
  }

  if (sel.serial && input.serialLines && input.serialLines.length > 0) {
    sectionsIncluded.push('serial');
    const tail = input.serialLines.slice(-MAX_SERIAL_LINES).join('\n');
    const trimmed = truncateMiddleOrTail(tail, MAX_SERIAL_CHARS, '... [serial log truncated]');
    blocks.push(`### Recent Serial Monitor / @KTEST Output\n\`\`\`text\n${trimmed}\n\`\`\``);
  }

  if (sel.customCode && input.customCode && input.customCode.trim()) {
    sectionsIncluded.push('customCode');
    const fenceLang = input.codeProfile === 'micropython-esp32' ? 'python' : 'cpp';
    const trimmed = truncateMiddleOrTail(
      input.customCode,
      MAX_CUSTOM_CODE_CHARS,
      '// ... [custom code truncated]'
    );
    blocks.push(`### Student's Custom Code\n\`\`\`${fenceLang}\n${trimmed}\n\`\`\``);
  }

  const contextMarkdown = blocks.join('\n\n');
  const systemInstruction = buildSystemInstruction(input.skillPreset, input.locale, 'readonly');
  return {
    systemInstruction,
    contextMarkdown,
    estimatedTokens: estimateTokens(`${systemInstruction}\n\n${contextMarkdown}`),
    sectionsIncluded
  };
}
