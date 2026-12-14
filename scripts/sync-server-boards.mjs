// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency Generator: Derives server/compile-service/boards.json (incl. toolchains[]) from src/boards/*/board.json
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const PREFERRED_ORDER = ['kcomp-v2', 'esp32-s3-devkit'];

export function buildServerBoardsManifest(rootDir = process.cwd()) {
  const boardsRoot = resolve(rootDir, 'src', 'boards');
  const entries = readdirSync(boardsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort((a, b) => {
      const ia = PREFERRED_ORDER.indexOf(a);
      const ib = PREFERRED_ORDER.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });

  const boards = {};
  const toolchainsByKey = new Map();

  for (const folder of entries) {
    const boardJsonPath = join(boardsRoot, folder, 'board.json');
    if (!existsSync(boardJsonPath)) continue;
    const raw = JSON.parse(readFileSync(boardJsonPath, 'utf-8'));
    if (!raw?.compile) continue;
    const c = raw.compile;
    const boardId = raw.id || folder;

    boards[boardId] = {
      label: raw.name || boardId,
      mcu: typeof raw.mcu === 'string' ? raw.mcu : (raw.mcu?.id || ''),
      core: c.core,
      toolchainGroup: c.toolchainGroup,
      fqbn: c.fqbn,
      artifactFormat: c.artifactFormat,
      outputFilename: c.outputFilename,
      flashMax: c.flashMax,
      ramMax: c.ramMax,
      timeoutMs: c.timeoutMs,
      ...(Array.isArray(c.espSegments) && c.espSegments.length ? { espSegments: c.espSegments } : {}),
      ...(raw.flashProfile?.micropythonFirmware ? { micropythonFirmware: raw.flashProfile.micropythonFirmware } : {}),
      prewarmSketch: c.prewarmSketch
    };

    const tcKey = `${c.toolchainGroup}|${c.core}|${c.coreVersion}`;
    if (!toolchainsByKey.has(tcKey)) {
      toolchainsByKey.set(tcKey, {
        group: c.toolchainGroup,
        core: c.core,
        version: c.coreVersion,
        ...(c.packageIndexUrl ? { packageIndexUrl: c.packageIndexUrl } : {}),
        ...(c.extraCore ? { extraCore: c.extraCore } : {}),
        ...(c.extraCoreVersion ? { extraCoreVersion: c.extraCoreVersion } : {})
      });
    }
  }

  return {
    schema: 'kcomp-compile-boards/2',
    generatedBy: 'scripts/sync-server-boards.mjs',
    toolchains: Array.from(toolchainsByKey.values()),
    boards
  };
}

export function syncServerBoards({ rootDir = process.cwd(), checkOnly = false } = {}) {
  const outPath = resolve(rootDir, 'server', 'compile-service', 'boards.json');
  const manifest = buildServerBoardsManifest(rootDir);
  const expected = `${JSON.stringify(manifest, null, 2)}\n`;
  const current = existsSync(outPath) ? readFileSync(outPath, 'utf-8').replace(/\r\n/g, '\n') : '';

  if (checkOnly) {
    return {
      inSync: current === expected,
      outPath,
      boardCount: Object.keys(manifest.boards).length,
      toolchainCount: manifest.toolchains.length
    };
  }

  writeFileSync(outPath, expected, 'utf-8');
  return {
    inSync: true,
    changed: current !== expected,
    outPath,
    boardCount: Object.keys(manifest.boards).length,
    toolchainCount: manifest.toolchains.length
  };
}

const isCli = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isCli) {
  const checkOnly = process.argv.includes('--check');
  const res = syncServerBoards({ checkOnly });
  if (checkOnly) {
    if (!res.inSync) {
      console.error(
        `[boards:sync-server] DRIFT DETECTED: server/compile-service/boards.json is out of sync with src/boards/*/board.json.\n` +
        `Run: npm run boards:sync-server`
      );
      process.exit(1);
    }
    console.log(
      `[boards:sync-server] OK: ${res.boardCount} boards, ${res.toolchainCount} toolchains in sync.`
    );
  } else {
    console.log(
      `[boards:sync-server] Wrote ${res.outPath} (${res.boardCount} boards, ${res.toolchainCount} toolchains).`
    );
  }
}
