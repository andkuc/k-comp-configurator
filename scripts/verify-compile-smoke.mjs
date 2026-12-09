// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency Pre-Release End-to-End Compile Smoke Gate (Golden Sketch + @KTEST per Board)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

function resolvePinExpr(board, pinId) {
  const meta = board.pins?.[pinId];
  if (!meta) return pinId;
  if (meta.mcuExpr) return meta.mcuExpr;
  if (board.mcu?.family === 'avr') {
    if (/^A[0-7]$/.test(pinId)) return pinId;
    const dm = pinId.match(/^D(\d+)$/);
    if (dm) return dm[1];
  }
  const gm = pinId.match(/^GPIO(\d+)$/i);
  if (gm) return gm[1];
  return meta.pinNum || pinId;
}

function buildMinimalKTestSketch(board) {
  const sdaPin = board.defaultI2cPins?.sda || 'A4';
  const sclPin = board.defaultI2cPins?.scl || 'A5';
  const sdaExpr = resolvePinExpr(board, sdaPin);
  const sclExpr = resolvePinExpr(board, sclPin);
  const wireBegin = board.capabilities?.hasPinMux
    ? `Wire.begin(${sdaExpr}, ${sclExpr});`
    : 'Wire.begin();';
  const baud = board.targetMeta?.defaultBaud || 115200;

  return [
    `// Smoke @KTEST Layer-0 Diagnostic Sketch (${board.name})`,
    '#include <Wire.h>',
    'void emitKTest() {',
    `  Serial.print(F("@KTEST {\\"v\\":1,\\"board\\":\\"${board.id}\\",\\"i2c\\":["));`,
    '  bool first = true;',
    '  for (uint8_t a = 0x03; a <= 0x77; a++) {',
    '    Wire.beginTransmission(a);',
    '    if (Wire.endTransmission() == 0) {',
    "      if (!first) Serial.print(',');",
    '      Serial.print(a);',
    '      first = false;',
    '    }',
    '  }',
    '  Serial.println(F("],\\"pins\\":{},\\"act\\":0}"));',
    '}',
    'void setup() {',
    `  Serial.begin(${baud});`,
    `  ${wireBegin}`,
    '  emitKTest();',
    '}',
    'void loop() {}',
    ''
  ].join('\n');
}

export function buildSmokeTestCases(rootDir = process.cwd(), boardFilter = null) {
  const boardsRoot = resolve(rootDir, 'src', 'boards');
  if (!existsSync(boardsRoot)) return [];

  const cases = [];
  const folders = readdirSync(boardsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  for (const folder of folders) {
    const bp = join(boardsRoot, folder, 'board.json');
    if (!existsSync(bp)) continue;
    const board = JSON.parse(readFileSync(bp, 'utf-8'));
    if (!board?.compile) continue;
    if (boardFilter && board.id !== boardFilter) continue;

    cases.push({
      id: `${board.id}:golden`,
      boardId: board.id,
      boardName: board.name,
      mcu: board.mcu?.id || '',
      codeProfile: board.defaultCodeProfile,
      kind: 'golden',
      filename: 'main.ino',
      content: board.compile.prewarmSketch
    });

    if ((board.capabilities?.hardwareUartCount ?? 0) > 0) {
      cases.push({
        id: `${board.id}:ktest`,
        boardId: board.id,
        boardName: board.name,
        mcu: board.mcu?.id || '',
        codeProfile: board.defaultCodeProfile,
        kind: 'ktest',
        filename: 'selftest.ino',
        content: buildMinimalKTestSketch(board)
      });
    }
  }
  return cases;
}

export async function runCompileSmoke({
  rootDir = process.cwd(),
  serverUrl = process.env.COMPILE_SERVER_URL || 'http://127.0.0.1:8787',
  authToken = process.env.AUTH_TOKEN || '',
  boardFilter = null,
  dryRun = false,
  fetchImpl = globalThis.fetch
} = {}) {
  const cases = buildSmokeTestCases(rootDir, boardFilter);
  if (cases.length === 0) {
    throw new Error(boardFilter ? `No compilable board found matching "${boardFilter}"` : 'No compilable boards found');
  }

  if (dryRun) {
    return { ok: true, dryRun: true, total: cases.length, passed: cases.length, results: cases.map((c) => ({ id: c.id, ok: true, dryRun: true })) };
  }

  const base = serverUrl.replace(/\/+$/, '');
  const headers = {
    'Content-Type': 'application/json',
    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
  };

  const healthRes = await fetchImpl(`${base}/api/v1/health`, { headers });
  if (!healthRes.ok) {
    throw new Error(`Compile server health check failed (${healthRes.status}) at ${base}/api/v1/health`);
  }
  const health = await healthRes.json();
  const availableBoards = new Set(Array.isArray(health.boards) ? health.boards : []);

  const results = [];
  let passed = 0;

  for (const tc of cases) {
    if (availableBoards.size > 0 && !availableBoards.has(tc.boardId)) {
      results.push({
        id: tc.id,
        boardId: tc.boardId,
        ok: false,
        error: `Board "${tc.boardId}" is not installed on compile server (installed: ${Array.from(availableBoards).join(', ')})`
      });
      continue;
    }

    const res = await fetchImpl(`${base}/api/v1/compile`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        boardId: tc.boardId,
        codeProfile: tc.codeProfile,
        files: [{ path: tc.filename, content: tc.content }]
      })
    });
    const body = await res.json();
    const ok = Boolean(res.ok && body?.ok);
    if (ok) passed++;
    results.push({
      id: tc.id,
      boardId: tc.boardId,
      ok,
      durationMs: body?.durationMs ?? 0,
      memory: body?.memory ?? null,
      error: ok ? undefined : (body?.error || JSON.stringify(body?.diagnostics || 'Compile failed'))
    });
  }

  return {
    ok: passed === cases.length,
    dryRun: false,
    serverUrl: base,
    total: cases.length,
    passed,
    results
  };
}

function parseCliArgs(argv) {
  const opts = {
    serverUrl: process.env.COMPILE_SERVER_URL || 'http://127.0.0.1:8787',
    authToken: process.env.AUTH_TOKEN || '',
    boardFilter: null,
    dryRun: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--url' && argv[i + 1]) opts.serverUrl = argv[++i];
    else if (a.startsWith('--url=')) opts.serverUrl = a.slice('--url='.length);
    else if (a === '--token' && argv[i + 1]) opts.authToken = argv[++i];
    else if (a.startsWith('--token=')) opts.authToken = a.slice('--token='.length);
    else if (a === '--board' && argv[i + 1]) opts.boardFilter = argv[++i];
    else if (a.startsWith('--board=')) opts.boardFilter = a.slice('--board='.length);
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--help' || a === '-h') {
      console.log('Usage: npm run verify:compile-smoke -- [--url http://127.0.0.1:8787] [--token <bearer>] [--board <id>] [--dry-run]');
      process.exit(0);
    }
  }
  return opts;
}

const isCli = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isCli) {
  const cli = parseCliArgs(process.argv.slice(2));
  runCompileSmoke(cli)
    .then((summary) => {
      if (summary.dryRun) {
        console.log(`[compile-smoke] DRY-RUN OK: ${summary.total} smoke case(s) prepared:`);
        for (const r of summary.results) console.log(`  - ${r.id}`);
        return;
      }
      console.log(`[compile-smoke] Server: ${summary.serverUrl} (${summary.passed}/${summary.total} passed)`);
      for (const r of summary.results) {
        if (r.ok) {
          const mem = r.memory ? ` | Flash ${r.memory.flashUsed}/${r.memory.flashMax} B | RAM ${r.memory.ramUsed}/${r.memory.ramMax} B` : '';
          console.log(`  ✔ ${r.id} (${r.durationMs} ms${mem})`);
        } else {
          console.error(`  ✖ ${r.id}: ${r.error}`);
        }
      }
      if (!summary.ok) process.exit(1);
    })
    .catch((err) => {
      console.error('[compile-smoke] Failed:', err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
