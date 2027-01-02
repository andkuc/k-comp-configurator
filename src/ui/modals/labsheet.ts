// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Multi-Board Printable Hardware Lab Sheet (BOM, Jumper Counts, Board Config & STOPP-Punkt Sign-Off)
import { APP_VERSION, COPYRIGHT_AUTHOR, COPYRIGHT_YEARS, CONFIGURATOR_REPO_URL } from '../../core/constants';
import { html, type Html } from '../../core/html';
import { formatRam } from '../../core/ram-format';
import { state } from '../../store/state';
import { getCleanProjectName } from '../../core/project-name';
import { $, must } from '../dom-utils';
import { openDialog } from '../layout/dialog';
import { getCompDef, getDisplayLabel, getModeLabel } from '../../core/hardware';
import { setHtml } from '../markup';
import { getCanvasDrawing, wireKeyOf } from '../workbench/canvas-drawing';
import { takeCleanPicture } from '../workbench/clean-picture';
import { t, tComp, tDipName, tOnboard, getLocale } from '../../i18n/index';
import { carrierOf, getActiveOnboardVariant } from '../../boards';
import { projectStore } from '../../store';
import type { BoardProfile } from '../../types';
import { listBomLines } from './labsheet-bom';
import { buildJumperBarHtml, countJumpers, jumperTotalText } from './labsheet-jumpers';
import { listSupplyWires, listWiredPins, pinDestination } from './labsheet-wires';

/** The mode of a part that has several, like the OLED of the K-Comp V2. On other boards the logic level. */
function describeVariant(board: BoardProfile): { label: string; value: string } {
  const ob = board.onboardPeripherals.find((o) => o.modeVariants?.length);
  if (!ob) return { label: t('print.kpiLogic'), value: `${board.electrical.logicVoltage}V Logic${carrierOf(state) ? ' · Breadboard' : ''}` };
  const mode = state.onboard[ob.id] ? getActiveOnboardVariant(ob, state.onboardVariants) : null;
  return { label: t('print.kpiOled'), value: mode ? `${getModeLabel(mode)} (${formatRam(mode.sramBytes)})` : t('print.oledDisabled') };
}

export function openPrintStopSheet() {
  must('#printModalHeading').textContent = t('print.heading');
  must('#printModalSubtitle').textContent = t('print.subtitle');
  $('#btnPrintTabLab')?.classList.add('active');
  $('#btnPrintTabCharter')?.classList.remove('active');
  $('#btnPrintShareLink')?.classList.add('hidden');
  const derived = projectStore.getDerived();
  const { board, dipStates, warnings, uartAssignments, supplies } = derived;
  const carrierActive = Boolean(carrierOf(state));

  const sramUsed = derived.sram.used;
  const sramPct = Math.round((sramUsed / board.electrical.sramBytes) * 100);
  const current = derived.currentBudget;
  const variant = describeVariant(board);

  // The picture first: drawing the canvas works out the rails and feeders that the BOM counts
  const picture = takeCleanPicture();
  const drawing = getCanvasDrawing();
  const { rails, feeders, carrierHoles } = drawing;
  const jumpers = countJumpers(state, board, drawing);

  // BOM Table Rows
  const bomRowsHtml = listBomLines(state, derived, jumpers).map((it) => html`
    <tr class="${it.isWire ? 'print-row-wire' : ''}">
      <td><span class="print-chk"></span></td>
      <td style="text-align:center;font-family:var(--mono);font-weight:800;">${it.qty}×</td>
      <td><strong>${it.name}</strong></td>
      <td>${it.spec}</td>
      <td>${it.source}</td>
    </tr>`);

  // Section 2: Either K-Comp V2 DIP Switch Block S1 OR Board Configuration & Pin-Mux Summary (ESP32-S3 etc.)
  let section2Html: Html;
  if (dipStates.length) {
    const dipCells = dipStates.map((d) => html`
      <div class="print-dip-cell ${d.on ? 'on' : 'off'}">
        <strong>S1-${d.id}: ${d.on ? t('common.on') : t('common.off')}</strong>
        <small>${d.pin} (${tDipName(board, d, true)})</small>
      </div>`);
    section2Html = html`
      <div>
        <h4 class="print-sec-title">${t('print.secDip')}</h4>
        <div class="print-dip-row">${dipCells}</div>
      </div>`;
  } else {
    const cfgCards: Array<{ title: string; val: string; sub: string; active?: boolean }> = [
      {
        title: t('print.cfgMountTitle'),
        val: carrierActive ? t('print.cfgMountBreadboard') : t('print.cfgMountStandalone'),
        sub: carrierActive ? t('print.cfgMountBreadboardSub') : t('print.cfgMountStandaloneSub'),
        active: carrierActive
      },
      {
        title: t('print.cfgLogicTitle'),
        val: `${board.electrical.logicVoltage}V`,
        sub: board.electrical.logicVoltage < 5 ? t('print.cfgLogic3v3Sub') : t('print.cfgLogic5vSub'),
        active: true
      }
    ];
    for (const ob of board.onboardPeripherals) {
      const { isOn } = derived.onboardStates[ob.id];
      cfgCards.push({
        title: tOnboard(board, ob, 'shortName'),
        val: isOn ? t('common.on') : t('common.off'),
        sub: ob.pinInfo || '',
        active: isOn
      });
    }
    if (board.defaultI2cPins) {
      const i2cCount = state.active.filter((i) => getCompDef(i.compId)?.interface === 'I2C').length;
      cfgCards.push({
        title: t('print.cfgI2cTitle'),
        val: i2cCount ? `${i2cCount}× ${t('print.cfgActive')}` : t('print.cfgUnused'),
        sub: `SDA ${board.defaultI2cPins.sda} / SCL ${board.defaultI2cPins.scl}`,
        active: i2cCount > 0
      });
    }
    const uartList = Object.values(uartAssignments);
    if (uartList.length) {
      const summary = uartList.map((u) => u.badgeLabel).join(', ');
      cfgCards.push({
        title: t('print.cfgUartTitle'),
        val: summary,
        sub: t('print.cfgUartSub', { count: uartList.length }),
        active: true
      });
    }
    section2Html = html`
      <div>
        <h4 class="print-sec-title">${t('print.secBoardCfg')}</h4>
        <div class="print-cfg-grid">
          ${cfgCards.map((c) => html`
            <div class="print-cfg-cell${c.active ? ' on' : ''}">
              <strong>${c.title}: ${c.val}</strong>
              <small>${c.sub}</small>
            </div>`)}
        </div>
      </div>`;
  }

  // Section 3: Wiring Checklist (includes K-Comp V2 breadboard feeders AND ESP32-S3 carrier feeders + exact holes + UART tags)
  const wireRows: Html[] = [];
  if (carrierActive) {
    for (const cf of feeders) {
      const sideLbl = cf.side === 'left' ? t('carrier.sideLeft') : t('carrier.sideRight');
      const pinLbl = board.pins[cf.feederPinId]?.label || cf.feederPinId;
      wireRows.push(html`
        <tr class="print-row-rail">
          <td><span class="print-chk"></span></td>
          <td><strong>${t('print.carrierFeederRow', { rail: cf.label, side: sideLbl })}</strong></td>
          <td><span class="pin-dot" style="display:inline-block;vertical-align:middle;margin-right:5px;background:${cf.color}"></span>${pinLbl}</td>
          <td><strong>${t('print.carrierFeederDest', { rail: cf.label, side: sideLbl })}</strong></td>
        </tr>`);
    }
  }
  for (const rail of rails) {
    const srcLbl = board.pins[rail.bpId]?.label || rail.bpId;
    wireRows.push(html`
      <tr class="print-row-rail">
        <td><span class="print-chk"></span></td>
        <td><strong>${t('print.bbRailRow', { label: rail.label })}</strong></td>
        <td><span class="pin-dot" style="display:inline-block;vertical-align:middle;margin-right:5px;background:${rail.color}"></span>${srcLbl}</td>
        <td><strong>${t('print.bbRailFeeds', { col: rail.feederHole.colName, count: rail.branches.length })}</strong></td>
      </tr>`);
    for (const br of rail.bridges) {
      wireRows.push(html`
        <tr class="print-row-rail">
          <td><span class="print-chk"></span></td>
          <td><strong>${t('print.bbBridgeRow', { label: rail.label })}</strong></td>
          <td>${t('print.bbHoleShort', { col: br.fromName, hole: 4 })}</td>
          <td><strong>${t('print.bbHoleShort', { col: br.toName, hole: 4 })}</strong></td>
        </tr>`);
    }
  }
  const wiring = { board, circuit: state.circuit, supplies };
  for (const inst of state.active) {
    const def = getCompDef(inst.compId);
    if (!def) continue;
    const role = getDisplayLabel(def);
    const protoTag = def.protoArea ? ` [${t('info.badgeProto')}]` : '';
    const uInfo = uartAssignments[inst.instanceId] || null;
    const uartTag = uInfo
      ? html` <span class="print-uart-tag ${uInfo.kind === 'hw' ? 'is-hw' : 'is-sw'}">${uInfo.badgeLabel}</span>`
      : '';
    if (!def.pins.length && def.requiresDriver) {
      wireRows.push(html`
        <tr>
          <td><span class="print-chk"></span></td>
          <td><strong>${role}</strong> (${def.name})</td>
          <td>M+ / M−</td>
          <td>${t('print.dcDest')}</td>
        </tr>`);
    } else {
      for (const p of listWiredPins(inst, def)) {
        const bbBranch = rails
          .flatMap((r) => r.branches)
          .find((b) => b.box?.inst.instanceId === inst.instanceId && b.p.id === p.id);
        const carrierHole = carrierActive ? carrierHoles[wireKeyOf(inst.instanceId, p.id)] : null;
        const rawPinLbl = pinDestination(inst, p.id, wiring);

        let bLbl = rawPinLbl;
        if (bbBranch && bbBranch.bbHole) {
          bLbl = t('print.bbPinDest', { col: bbBranch.bbHole.colName, hole: bbBranch.bbHole.holeNum, label: bbBranch.bbHole.rail.label });
        } else if (carrierHole) {
          bLbl = carrierHole.kind === 'rail'
            ? t('print.carrierRailDest', { hole: carrierHole.label })
            : t('print.carrierRowDest', { hole: carrierHole.label, pin: rawPinLbl });
        }

        const isUartPin = p.role === 'UART_RX' || p.role === 'UART_TX';
        wireRows.push(html`
          <tr>
            <td><span class="print-chk"></span></td>
            <td><strong>${role}</strong> (${def.name})${protoTag}${isUartPin ? uartTag : ''}</td>
            <td><span class="pin-dot" style="display:inline-block;vertical-align:middle;margin-right:5px;background:${p.color}"></span>${p.id}</td>
            <td><strong>${bLbl}</strong></td>
          </tr>`);
      }
    }
  }

  wireRows.push(...listSupplyWires(wiring).map(({ item, pin, dest }) => html`
    <tr>
      <td><span class="print-chk"></span></td>
      <td><strong>${item}</strong></td>
      <td>${pin}</td>
      <td><strong>${dest}</strong></td>
    </tr>`));

  const safetyNotes = [
    ...warnings.map((w) => w.text),
    ...state.active.filter((i) => getCompDef(i.compId)?.voltage?.includes('ONLY')).map((i) => t('print.strictlyVoltage', { name: getDisplayLabel(getCompDef(i.compId)), voltage: getCompDef(i.compId)?.voltage || '' })),
    ...state.active.filter((i) => getCompDef(i.compId)?.protoArea).map((i) => `${getDisplayLabel(getCompDef(i.compId))}: ${tComp(getCompDef(i.compId), 'protoNote') || t('info.protoDefault')}`)
  ];

  const today = new Date().toLocaleDateString(getLocale() === 'de' ? 'de-AT' : (getLocale() === 'sq' ? 'sq-AL' : undefined));
  const bannerDesc = dipStates.length
    ? t('print.bannerDesc')
    : t('print.bannerDescGeneric', { board: board.shortName, voltage: board.electrical.logicVoltage });
  const boardPinColHead = carrierActive
    ? t('print.colBoardBreadboardPin', { board: board.shortName })
    : t('print.colBoardPinDynamic', { board: board.shortName });

  const sheet = must('#printSheet');
  setHtml(sheet, html`
    <div class="stop-banner">
      <div class="stop-oct">!</div>
      <div>
        <h3>${t('print.bannerTitle')}</h3>
        <p>${bannerDesc}</p>
      </div>
    </div>

    <div class="print-meta-grid">
      <div class="print-kpi"><div class="print-kpi-lbl">${t('print.kpiProject')}</div><div class="print-kpi-val">${getCleanProjectName(state) || t('print.kpiUntitled')}</div></div>
      <div class="print-kpi"><div class="print-kpi-lbl">${t('print.kpiBoard')}</div><div class="print-kpi-val">${board.name}</div></div>
      <div class="print-kpi"><div class="print-kpi-lbl">${t('print.kpiJumpers')}</div><div class="print-kpi-val">${jumperTotalText(jumpers)}</div></div>
      <div class="print-kpi"><div class="print-kpi-lbl">${t('print.kpiCurrent')}</div><div class="print-kpi-val">~${current.total} mA / ${current.max} mA</div></div>
      <div class="print-kpi"><div class="print-kpi-lbl">${t('print.kpiSram')}</div><div class="print-kpi-val">${sramPct}% (${formatRam(sramUsed)} / ${formatRam(board.electrical.sramBytes)})</div></div>
      <div class="print-kpi"><div class="print-kpi-lbl">${variant.label}</div><div class="print-kpi-val">${variant.value}</div></div>
    </div>

    <div class="print-svg-box"></div>

    ${safetyNotes.length ? html`
      <div class="print-warn-box">
        <strong>${t('print.safetyTitle')}</strong>
        <ul>${safetyNotes.map((s) => html`<li>${s}</li>`)}</ul>
      </div>` : ''}

    <div>
      <h4 class="print-sec-title">${t('print.secBom')}</h4>
      <table class="print-table">
        <thead>
          <tr>
            <th style="width:28px">${t('print.colOk')}</th>
            <th style="width:46px;text-align:center">${t('print.bomColQty')}</th>
            <th>${t('print.bomColItem')}</th>
            <th>${t('print.bomColModel')}</th>
            <th>${t('print.bomColSource')}</th>
          </tr>
        </thead>
        <tbody>${bomRowsHtml}</tbody>
      </table>
      ${buildJumperBarHtml(jumpers)}
    </div>

    ${section2Html}

    <div>
      <h4 class="print-sec-title">${t('print.secWires', { count: wireRows.length })}</h4>
      ${wireRows.length ? html`
        <table class="print-table">
          <thead><tr><th style="width:28px">${t('print.colOk')}</th><th>${t('print.colModule')}</th><th>${t('print.colModPin')}</th><th>${boardPinColHead}</th></tr></thead>
          <tbody>${wireRows}</tbody>
        </table>` : html`<p style="font-size:12px;color:#475569;margin:4px 0;">${t('print.noExternal')}</p>`}
    </div>

    <div class="print-sign-grid">
      <div class="print-sign-field">${t('print.signStudent')}</div>
      <div class="print-sign-field">${t('print.signDate', { date: today })}</div>
      <div class="print-sign-field">${t('print.signTeacher')}</div>
    </div>
    <div class="print-copyright-foot">
      <span>K-Comp Configurator v${APP_VERSION} · © ${COPYRIGHT_YEARS} ${COPYRIGHT_AUTHOR}</span>
      <span>${CONFIGURATOR_REPO_URL.replace('https://', '')}</span>
    </div>`);

  if (picture) sheet.querySelector('.print-svg-box')?.append(picture);

  openDialog($('#printModal'), sheet);
}
