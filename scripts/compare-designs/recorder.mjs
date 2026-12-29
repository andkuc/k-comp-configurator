// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Loads the design recorder (`src/__tests__/design-record/`) of one version of the app into Node, through Vite and without a page.
import { createServer } from 'vite';

/** `server.watch: null` gets lost when Vite merges it with the config of the project, and watching all files costs seconds. */
const WITHOUT_WATCHING = { name: 'kcomp-without-watching', configResolved: (config) => { config.server.watch = null; } };

/** `rollDesign` and `repeatDesign` of the version in `root`. `close` ends Vite. */
export async function loadRecorder(root) {
  const vite = await createServer({
    root,
    appType: 'custom',
    logLevel: 'error',
    plugins: [WITHOUT_WATCHING],
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] }
  });
  const { rollDesign, repeatDesign } = await vite.ssrLoadModule('/src/__tests__/design-record/random-designs.ts');
  return { rollDesign, repeatDesign, close: () => vite.close() };
}
