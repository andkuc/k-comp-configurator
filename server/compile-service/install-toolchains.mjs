// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency Build-Time Toolchain Installer (Reads Declarative boards.json toolchains[], Zero Dockerfile Edits per Board)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));

/**
 * Parses `INSTALL_GROUPS` (e.g. "avr,esp32", "avr", "all") with clean fallback for legacy `INSTALL_ESP32_CORE=false`.
 */
export function resolveRequestedGroups(env = process.env) {
  const raw = String(env.INSTALL_GROUPS || '').trim();
  if (raw) {
    if (raw.toLowerCase() === 'all' || raw === '*') return null; // null = install all declared groups
    return new Set(
      raw
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    );
  }
  const espFlag = String(env.INSTALL_ESP32_CORE || '').trim().toLowerCase();
  if (espFlag === 'false' || espFlag === '0' || espFlag === 'no') {
    return new Set(['avr']);
  }
  return null; // install all declared groups by default
}

export function selectToolchains(boardsJson, env = process.env) {
  const all = Array.isArray(boardsJson?.toolchains) ? boardsJson.toolchains : [];
  const groups = resolveRequestedGroups(env);
  if (!groups) return all;
  return all.filter((tc) => groups.has(String(tc.group || '').toLowerCase()));
}

function runCli(cliBin, args) {
  console.log(`[install-toolchains] ${cliBin} ${args.join(' ')}`);
  execFileSync(cliBin, args, { stdio: 'inherit' });
}

function packageNeedsExtraCore(cliDataDir, coreId) {
  if (!cliDataDir || !coreId || !coreId.includes(':')) return false;
  const [vendor, arch] = coreId.split(':', 2);
  const archDir = join(cliDataDir, 'packages', vendor, 'hardware', arch);
  if (!existsSync(archDir)) return false;
  for (const ver of readdirSync(archDir)) {
    const boardsTxt = join(archDir, ver, 'boards.txt');
    if (!existsSync(boardsTxt)) continue;
    const text = readFileSync(boardsTxt, 'utf-8');
    if (/build\.(?:core|variant)=arduino:/.test(text)) return true;
  }
  return false;
}

export function installToolchainsFromManifest({
  boardsFile = resolve(MODULE_DIR, 'boards.json'),
  cliBin = process.env.ARDUINO_CLI_BIN || 'arduino-cli',
  cliDataDir = process.env.ARDUINO_DIRECTORIES_DATA || process.env.ARDUINO_DATA_DIR || '',
  env = process.env,
  dryRun = false
} = {}) {
  const parsed = JSON.parse(readFileSync(boardsFile, 'utf-8'));
  const selected = selectToolchains(parsed, env);
  if (selected.length === 0) {
    console.warn('[install-toolchains] No matching toolchains selected for INSTALL_GROUPS.');
    return { selected, commands: [] };
  }

  const commands = [['config', 'init', '--overwrite']];
  const seenUrls = new Set();
  for (const tc of selected) {
    const urlOverride =
      tc.core === 'kcomp:avr' && env.KCOMP_INDEX_URL ? String(env.KCOMP_INDEX_URL).trim() : tc.packageIndexUrl;
    if (urlOverride && !seenUrls.has(urlOverride)) {
      seenUrls.add(urlOverride);
      commands.push(['config', 'add', 'board_manager.additional_urls', urlOverride]);
    }
  }
  commands.push(['core', 'update-index']);

  const installedExtras = new Set();
  for (const tc of selected) {
    const verOverride =
      tc.core === 'kcomp:avr' && env.KCOMP_AVR_VERSION ? String(env.KCOMP_AVR_VERSION).trim() : tc.version;
    commands.push(['core', 'install', `${tc.core}@${verOverride}`]);
  }

  if (dryRun) {
    for (const tc of selected) {
      if (tc.extraCore && tc.extraCoreVersion) {
        const extraSpec = `${tc.extraCore}@${tc.extraCoreVersion}`;
        if (!installedExtras.has(extraSpec)) {
          installedExtras.add(extraSpec);
          commands.push(['core', 'install', extraSpec]);
        }
      }
    }
    return { selected, commands };
  }

  for (const args of commands) {
    runCli(cliBin, args);
  }

  for (const tc of selected) {
    if (!tc.extraCore || !tc.extraCoreVersion) continue;
    const extraSpec = `${tc.extraCore}@${tc.extraCoreVersion}`;
    if (installedExtras.has(extraSpec)) continue;
    if (packageNeedsExtraCore(cliDataDir, tc.core)) {
      installedExtras.add(extraSpec);
      console.log(`[install-toolchains] Slim ${tc.core} references ${tc.extraCore} — installing ${extraSpec}`);
      runCli(cliBin, ['core', 'install', extraSpec]);
    }
  }

  runCli(cliBin, ['core', 'list']);
  return { selected, commands };
}

/**
 * Downloads and SHA-256-verifies declared upstream MicroPython firmwares into FIRMWARE_CACHE_DIR
 * at local Docker build time (zero third-party binaries committed in the repository).
 */
export async function downloadMicropythonFirmwares({
  boardsFile = resolve(MODULE_DIR, 'boards.json'),
  firmwareCacheDir = process.env.FIRMWARE_CACHE_DIR || '',
  env = process.env,
  fetchImpl = (url) => fetch(url)
} = {}) {
  const flag = String(env.INSTALL_MICROPYTHON_FIRMWARE || 'true').trim().toLowerCase();
  if (!firmwareCacheDir || flag === 'false' || flag === '0' || flag === 'no') {
    return [];
  }
  const parsed = JSON.parse(readFileSync(boardsFile, 'utf-8'));
  const groups = resolveRequestedGroups(env);
  const downloaded = [];

  for (const [boardId, spec] of Object.entries(parsed?.boards || {})) {
    const mp = spec?.micropythonFirmware;
    if (!mp || !mp.directUrl || !mp.sha256) continue;
    const grp = String(spec.toolchainGroup || '').toLowerCase();
    if (groups && grp && !groups.has(grp)) continue;

    console.log(`[install-toolchains] Downloading MicroPython ${mp.version} (${mp.variant}) for "${boardId}"…`);
    const res = await fetchImpl(mp.directUrl);
    if (!res.ok) {
      throw new Error(`Failed to fetch MicroPython firmware for "${boardId}" (HTTP ${res.status}): ${mp.directUrl}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const actualSha = createHash('sha256').update(buf).digest('hex');
    const expectedSha = String(mp.sha256).trim().toLowerCase();
    if (actualSha !== expectedSha) {
      throw new Error(
        `SHA-256 mismatch for "${boardId}" MicroPython firmware: expected ${expectedSha}, got ${actualSha}`
      );
    }

    const outDir = join(resolve(firmwareCacheDir), boardId);
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'micropython.bin'), buf);
    writeFileSync(
      join(outDir, 'meta.json'),
      `${JSON.stringify({ boardId, version: mp.version, variant: mp.variant, filename: mp.filename, flashOffset: mp.flashOffset ?? 0, eraseAll: mp.eraseAll !== false, sha256: actualSha, bytes: buf.byteLength, license: mp.license }, null, 2)}\n`,
      'utf-8'
    );
    console.log(`[install-toolchains] Verified & cached "${boardId}" MicroPython (${buf.byteLength} B, sha256=${actualSha.slice(0, 12)}…).`);
    downloaded.push({ boardId, bytes: buf.byteLength, sha256: actualSha });
  }
  return downloaded;
}

const isCli = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isCli) {
  const dryRun = process.argv.includes('--dry-run');
  const res = installToolchainsFromManifest({ dryRun });
  if (dryRun) {
    console.log(JSON.stringify(res, null, 2));
  } else {
    await downloadMicropythonFirmwares();
  }
}
