// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
import { copyFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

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

export default defineConfig({
  base: './',
  plugins: [copyRootLegalFiles()],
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
});
