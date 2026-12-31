// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnv, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const PKG_VERSION: string = (
  JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf-8')) as { version: string }
).version;

function buildOptionalDevAiProxy(rawTarget: string | undefined) {
  const trimmed = (rawTarget || '').trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
    const basePath = parsed.pathname.replace(/\/+$/, '');
    return {
      '/_dev-ai': {
        target: parsed.origin,
        changeOrigin: true,
        secure: true,
        rewrite: (path: string) => path.replace(/^\/_dev-ai/, basePath),
        configure: (proxy: { on: (ev: string, fn: (req: { setHeader: (k: string, v: string) => void }) => void) => void }) => {
          proxy.on('proxyReq', (proxyReq) => {
            proxyReq.setHeader('origin', parsed.origin);
          });
        }
      }
    };
  } catch {
    return undefined;
  }
}

function copyRootLegalFiles() {
  return {
    name: 'kcomp-copy-legal-files',
    closeBundle() {
      const distDir = resolve(__dirname, 'dist');
      for (const file of ['LICENSE', 'NOTICE', 'THIRD_PARTY_LICENSES.md']) {
        const src = resolve(__dirname, file);
        if (existsSync(src)) {
          copyFileSync(src, resolve(distDir, file));
        }
      }
    }
  };
}

function kcompDevDocEditorPlugin(): Plugin {
  const MOD_ID_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;
  const LOC_RE = /^[a-z]{2}$/;
  const FORBIDDEN_RE = /\bArduino\b/i;
  const UNSAFE_HTML_RE = /<\s*(?:script|iframe|object|embed|svg|style|filter)\b|javascript\s*:|\bon[a-z]+\s*=/i;

  return {
    name: 'kcomp-dev-doc-editor',
    configureServer(server) {
      server.middlewares.use('/__kcomp-dev/doc-editor/ping', (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: true }));
      });
      server.middlewares.use('/__kcomp-dev/doc-editor/save', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end('Method Not Allowed');
          return;
        }
        let body = '';
        req.on('data', (chunk) => {
          body += String(chunk);
          if (body.length > 256 * 1024) {
            res.statusCode = 413;
            res.end('Payload Too Large');
            req.destroy();
          }
        });
        req.on('end', () => {
          try {
            const parsed = JSON.parse(body) as { moduleId?: string; locale?: string; content?: string };
            const moduleId = String(parsed.moduleId || '').trim();
            const locale = String(parsed.locale || '').trim().toLowerCase();
            const content = String(parsed.content || '');
            if (!MOD_ID_RE.test(moduleId) || !LOC_RE.test(locale)) {
              res.statusCode = 400;
              res.end('Invalid moduleId or locale');
              return;
            }
            if (!content.trim() || FORBIDDEN_RE.test(content) || UNSAFE_HTML_RE.test(content)) {
              res.statusCode = 400;
              res.end('Guide content failed policy or safety validation');
              return;
            }
            const modDir = resolve(__dirname, 'catalog', 'modules', moduleId);
            if (!existsSync(modDir)) {
              res.statusCode = 404;
              res.end(`Unknown module "${moduleId}"`);
              return;
            }
            const normalized = `${content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trimEnd()}\n`;
            writeFileSync(resolve(modDir, `guide.${locale}.md`), normalized, 'utf-8');
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true }));
          } catch (err) {
            res.statusCode = 400;
            res.end(err instanceof Error ? err.message : 'Invalid request');
          }
        });
      });
    }
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const proxy = buildOptionalDevAiProxy(env.VITE_DEV_AI_PROXY_TARGET);

  return {
    base: './',
    define: {
      __APP_VERSION__: JSON.stringify(PKG_VERSION)
    },
    plugins: [copyRootLegalFiles(), kcompDevDocEditorPlugin()],
    ...(proxy ? { server: { proxy } } : {}),
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks(id) {
            const norm = id.replace(/\\/g, '/');
            const guideMatch = norm.match(/\/catalog\/modules\/[^/]+\/guide\.([a-z]{2})\.md/);
            if (guideMatch) {
              return guideMatch[1] === 'en' ? 'chunk-catalog-data' : `chunk-module-guides-${guideMatch[1]}`;
            }
            const boardL10nMatch = norm.match(/\/src\/boards\/[^/]+\/l10n\.([a-z]{2})\.json$/);
            if (boardL10nMatch) {
              return `chunk-i18n-${boardL10nMatch[1]}`;
            }
            if (norm.includes('/src/boards/') && (norm.endsWith('/board.json') || norm.endsWith('/presets.json'))) {
              return 'chunk-boards-data';
            }
            if (
              (norm.includes('/catalog/modules/') && (norm.endsWith('/module.json') || norm.includes('/module.svg'))) ||
              /\/src\/catalog\/packs\/[^/]+\/pack-core\.json$/.test(norm)
            ) {
              return 'chunk-catalog-data';
            }
            if (norm.includes('/src/i18n/de')) return 'chunk-i18n-de';
            if (norm.includes('/src/i18n/sq')) return 'chunk-i18n-sq';
            if (norm.includes('/node_modules/esptool-js')) return 'chunk-esptool';
            if (norm.includes('/node_modules/clipper2-ts')) return 'chunk-shield-clipper';
            if (norm.includes('/node_modules/three')) return 'chunk-shield-3d';
            return undefined;
          }
        }
      }
    },
    test: {
      environment: 'jsdom',
      // #109: half the logical CPUs (about one worker per physical core). With the default (all threads but
      // one) the jsdom UI suites, which import the whole app, starve the main-process transform pipeline and
      // run into the test timeout (12 threads: 28 failures at 5 s). Measured there: 6 workers 37 s, 2 workers 120 s.
      maxWorkers: '50%',
      // #228: the limit is there for a test that hangs, not for a slow computer. With a throttled processor good tests
      // take up to 6 s. A test that works longer on purpose, such as hundreds of random parts, names its own limit.
      testTimeout: 20_000,
      hookTimeout: 20_000,
      globals: true,
      setupFiles: ['src/__tests__/setup.ts'],
      include: ['src/__tests__/**/*.test.ts']
    }
  };
});
