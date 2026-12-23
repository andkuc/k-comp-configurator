// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Bottom-Nav Section Icons (#91): 24×24 stroke glyphs, inner SVG markup only (the nav renderer adds the <svg> frame)

export const SECTION_ICONS = {
  board: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.5"/><circle cx="16" cy="15" r="1.5"/><path d="M9.5 9H14v4.5"/>',
  parts: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M17.5 14v7M14 17.5h7"/>',
  wiring: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
  monitor: '<rect x="3" y="4" width="18" height="16" rx="2"/><polyline points="7 9 10 12 7 15"/><path d="M12.5 15H17"/>',
  plotter: '<path d="M4 4v16h16"/><polyline points="7 14 10.5 9 14 12.5 19 6"/>',
  flash: '<polygon points="13 2 4 14 11 14 10 22 20 9.5 13 9.5"/>',
  view3d: '<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
  phases: '<circle cx="5" cy="6" r="2"/><circle cx="5" cy="18" r="2"/><path d="M5 8v8M10.5 6H20M10.5 12H17M10.5 18H20"/>',
  check: '<rect x="4" y="4" width="16" height="17" rx="2"/><path d="M9 4V2.5h6V4"/><polyline points="8.5 13 11 15.5 15.5 10.5"/>'
} as const;
