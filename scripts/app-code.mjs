// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Loads code of the app into Node, through Vite and without a page. Only what needs no page runs there.
import { createServer } from 'vite';

/** `server.watch: null` gets lost when Vite merges it with the config of the project, and watching all files costs seconds. */
const WITHOUT_WATCHING = { name: 'kcomp-without-watching', configResolved: (config) => { config.server.watch = null; } };

/** `load('/src/…')` gives what a file of the version in `root` exports. `close` ends Vite. */
export async function openAppCode(root) {
  const vite = await createServer({
    root,
    appType: 'custom',
    logLevel: 'error',
    plugins: [WITHOUT_WATCHING],
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] }
  });
  return { load: (path) => vite.ssrLoadModule(path), close: () => vite.close() };
}
