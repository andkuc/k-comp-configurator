// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Electrical Net Classifier: groups electrically connected pins (5V, 3.3V, GND, I2C SDA/SCL, RESET, or signal pin)
import { getActiveBoard } from '../boards';
import { t } from '../i18n/index';

export function getNetMeta(bpId: string | null | undefined): { id: string; label: string } {
  if (!bpId) return { id: 'NET_NONE', label: '' };
  const pinMeta = getActiveBoard()?.pins?.[bpId];
  const caps = pinMeta?.caps || [];
  if (caps.includes('5V')) return { id: 'NET_5V', label: t('net.5v') };
  if (caps.includes('3V3')) return { id: 'NET_3V3', label: t('net.3v3') };
  if (caps.includes('GND')) return { id: 'NET_GND', label: t('net.gnd') };
  if (caps.includes('I2C_SDA')) return { id: 'NET_I2C_SDA', label: t('net.sda') };
  if (caps.includes('I2C_SCL')) return { id: 'NET_I2C_SCL', label: t('net.scl') };
  if (caps.includes('RESET')) return { id: 'NET_RESET', label: t('net.reset') };
  const pinLabel = pinMeta?.label || bpId;
  return { id: `NET_${bpId}`, label: t('net.signal', { pin: pinLabel }) };
}
