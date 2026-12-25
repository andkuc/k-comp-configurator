// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Names of electrical nets for the user: rails, buses and signal pins of the active board
import { getActiveBoard } from '../boards';
import { t } from '../i18n/index';
import { isSharedNetId, resolveBoardNet, type SharedNetId } from './board-nets';

const NET_LABEL_KEYS: Readonly<Record<SharedNetId, string>> = {
  NET_5V: 'net.5v',
  NET_3V3: 'net.3v3',
  NET_VIN: 'net.vin',
  NET_DC_IN: 'net.dcIn',
  NET_GND: 'net.gnd',
  NET_I2C_SDA: 'net.sda',
  NET_I2C_SCL: 'net.scl',
  NET_RESET: 'net.reset'
};

export function getNetMeta(bpId: string | null | undefined): { id: string; label: string } {
  if (!bpId) return { id: 'NET_NONE', label: '' };
  const net = resolveBoardNet(getActiveBoard(), bpId);
  return { id: net.id, label: isSharedNetId(net.id) ? t(NET_LABEL_KEYS[net.id]) : t('net.signal', { pin: net.label }) };
}
