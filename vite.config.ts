// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnv } from 'vite';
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

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const proxy = buildOptionalDevAiProxy(env.VITE_DEV_AI_PROXY_TARGET);

  return {
    base: './',
    define: {
      __APP_VERSION__: JSON.stringify(PKG_VERSION)
    },
    plugins: [copyRootLegalFiles()],
    ...(proxy ? { server: { proxy } } : {}),
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks(id) {
            const norm = id.replace(/\\/g, '/');
            if (norm.includes('/src/catalog/library-api-data')) return 'chunk-library-api';
            if (norm.includes('/src/catalog/component-guide-data')) return 'chunk-component-guides';
            if (norm.includes('/src/catalog/components.json') || norm.includes('/src/catalog/packs/kcomp-avr-v2/pack-core.json')) {
              return 'chunk-catalog-data';
            }
            if (norm.includes('/src/i18n/de')) return 'chunk-i18n-de';
            if (norm.includes('/src/i18n/sq')) return 'chunk-i18n-sq';
            if (norm.includes('/node_modules/esptool-js')) return 'chunk-esptool';
            return undefined;
          }
        }
      }
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['src/__tests__/setup.ts'],
      include: ['src/__tests__/**/*.test.ts']
    }
  };
});
