// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// WebGL2 Probe for the Capability Service (#93): needs a canvas, so it lives in the UI layer
import { registerCapabilityProbe } from '../services/capabilities';

function probeWebGl2(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return false;
  // Browsers allow only a few live contexts per page: give this one back right away.
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return true;
}

export function registerWebGlProbe(): void {
  registerCapabilityProbe('webgl2', probeWebGl2);
}
