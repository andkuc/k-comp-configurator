// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pin Table of the Project Charter: What Uses Each Pin of the Board Right Now
import { carrierOf } from '../boards';
import { getCompDef, getDisplayLabel, occupancyOf, withPartNames } from '../core/hardware';
import { html, type Html } from '../core/html';
import { t, tBlockedPin } from '../i18n/index';
import type { DerivedWorkspace, Design } from '../types';
import { getCanvasDrawing } from './workbench/canvas-drawing';

export function buildLivePinManagementHtml(design: Design, { board, pinOccupancy }: DerivedWorkspace): Html {
  const allPins = board.pins;
  const busParts = [...new Set(Object.values(board.defaultI2cPins ?? {}).flatMap((id) => pinOccupancy[id].parts))];

  const describePin = (bpId: string): { status: 'free' | 'used' | 'reserved'; text: string } => {
    const meta = allPins[bpId];
    const { claim: ext, onboard: ob, parts } = occupancyOf(pinOccupancy, bpId);
    if (ext) {
      const inst = design.active.find((i) => i.instanceId === ext.instanceId);
      const def = inst ? getCompDef(inst.compId) : null;
      return { status: 'used', text: withPartNames(`${def ? getDisplayLabel(def) : ext.compName} (${ext.compPinId})`, parts) };
    }
    if (ob) {
      const tag = ob.dip ? `S1-${ob.dip}` : (ob.hardwired ? 'HW' : 'ON');
      return { status: 'used', text: withPartNames(`${ob.name} (${tag})`, parts) };
    }
    if (meta && meta.blocked) {
      return { status: 'reserved', text: withPartNames(tBlockedPin(board, bpId) || meta.reason || t('charter.pinReserved'), parts) };
    }
    if (parts.length) return { status: 'used', text: parts.join(', ') };
    return { status: 'free', text: t('charter.pinFree') };
  };

  if (!board.capabilities.hasPinMux) {
    const leftPins = ['D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9'];
    const rightPins = ['D10', 'D11', 'D12', 'D13', 'A0', 'A1', 'A2', 'A3'];
    const rows = leftPins.map((lp, idx) => {
      const rp = rightPins[idx];
      const lInfo = describePin(lp);
      const rInfo = describePin(rp);
      return html`
        <tr>
          <td class="ch-pin-id"><strong>${lp}</strong></td>
          <td class="ch-pin-st is-${lInfo.status}">${lInfo.text}</td>
          <td class="ch-pin-id"><strong>${rp}</strong></td>
          <td class="ch-pin-st is-${rInfo.status}">${rInfo.text}</td>
        </tr>`;
    });

    const i2cUsers = [
      ...board.onboardPeripherals.filter((o) => o.i2cAddr && design.onboard[o.id]).map((o) => `${o.shortName || o.name} (${o.i2cAddr})`),
      ...design.active
        .filter((i) => getCompDef(i.compId)?.interface === 'I2C')
        .map((i) => {
          const d = getCompDef(i.compId);
          return `${getDisplayLabel(d)}${d?.i2cAddr ? ` (${d.i2cAddr})` : ''}`;
        })
    ];
    return html`
      <table class="charter-pin-table">
        <tbody>
          ${rows}
          <tr>
            <td class="ch-pin-id"><strong>A4 / A5</strong></td>
            <td colspan="3" class="ch-pin-st ${i2cUsers.length ? 'is-used' : 'is-free'}"><strong>I²C (SDA/SCL):</strong> ${withPartNames(i2cUsers.length ? i2cUsers.join(' · ') : t('charter.pinFree'), busParts)}</td>
          </tr>
        </tbody>
      </table>`;
  }

  // Generic board (e.g. ESP32-S3 DevKitC-1): show all assigned GPIO & I2C pins in compact 2-column table + free I/O summary
  const carrierActive = Boolean(carrierOf(design));
  const usedPins: Array<{ id: string; desc: string }> = [];
  for (const [bpId, meta] of Object.entries(allPins)) {
    if (!meta.signalPin) continue;
    const { claim, onboard, parts } = pinOccupancy[bpId];
    if (claim || onboard || parts.length) {
      const info = describePin(bpId);
      const hole = carrierActive
        ? Object.entries(getCanvasDrawing().carrierHoles).find(([k]) => {
            const [instId, cpId] = k.split('::');
            const inst = design.active.find((a) => a.instanceId === instId);
            return inst && inst.pinMap[cpId] === bpId;
          })?.[1]
        : null;
      const suffix = hole && hole.kind === 'row' ? ` [${hole.label}]` : '';
      usedPins.push({ id: bpId, desc: `${info.text}${suffix}` });
    }
  }
  const i2cUsers = design.active
    .filter((i) => getCompDef(i.compId)?.interface === 'I2C')
    .map((i) => {
      const d = getCompDef(i.compId);
      return `${getDisplayLabel(d)}${d?.i2cAddr ? ` (${d.i2cAddr})` : ''}`;
    });

  const freeCount = Object.entries(allPins)
    .filter(([id, m]) => m.signalPin && pinOccupancy[id].isFree)
    .length;

  const pairRows: Html[] = [];
  for (let i = 0; i < usedPins.length; i += 2) {
    const a = usedPins[i];
    const b = usedPins[i + 1];
    pairRows.push(html`
      <tr>
        <td class="ch-pin-id"><strong>${a.id}</strong></td>
        <td class="ch-pin-st is-used">${a.desc}</td>
        <td class="ch-pin-id">${b ? html`<strong>${b.id}</strong>` : ''}</td>
        <td class="ch-pin-st ${b ? 'is-used' : 'is-free'}">${b ? b.desc : ''}</td>
      </tr>`);
  }

  return html`
    <table class="charter-pin-table">
      <tbody>
        ${pairRows}
        <tr>
          <td class="ch-pin-id"><strong>${board.defaultI2cPins ? `${board.defaultI2cPins.sda}/${board.defaultI2cPins.scl}` : 'I²C'}</strong></td>
          <td colspan="3" class="ch-pin-st ${i2cUsers.length ? 'is-used' : 'is-free'}"><strong>I²C Bus:</strong> ${withPartNames(i2cUsers.length ? i2cUsers.join(' · ') : t('charter.pinFree'), busParts)} · ${t('charter.freeIoSummary', { count: freeCount, board: board.shortName })}</td>
        </tr>
      </tbody>
    </table>`;
}
