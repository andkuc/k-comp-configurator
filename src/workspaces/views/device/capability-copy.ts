// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Device Workspace Copy for Missing Browser Capabilities (#93): the capability decides, the platform only words it
import { getPlatformHint, hasCapability, type PlatformHint } from '../../../services';
import type { BoardFlashProfile } from '../../../types';

/** i18n keys for "this browser cannot do that", one set per platform. */
export interface MissingCapabilityCopy {
  readonly serialTitle: string;
  readonly serialDesc: string;
  readonly resetNoSerial: string;
  readonly resetNoHid: string;
  readonly usbaspNoUsb: string;
}

const COPY: Readonly<Record<PlatformHint, MissingCapabilityCopy>> = {
  other: {
    serialTitle: 'dev.noWebSerialTitle',
    serialDesc: 'dev.noWebSerialDesc',
    resetNoSerial: 'dev.autoResetInfoNoWebSerial',
    resetNoHid: 'dev.autoResetInfoNoWebHid',
    usbaspNoUsb: 'dev.usbaspNoWebUsbHint'
  },
  ios: {
    serialTitle: 'dev.noWebSerialTitleIos',
    serialDesc: 'dev.noWebSerialDescIos',
    resetNoSerial: 'dev.autoResetInfoIos',
    resetNoHid: 'dev.autoResetInfoIos',
    usbaspNoUsb: 'dev.usbaspNoWebUsbHintIos'
  },
  android: {
    serialTitle: 'dev.noWebSerialTitleAndroid',
    serialDesc: 'dev.noWebSerialDescAndroid',
    resetNoSerial: 'dev.autoResetInfoNoWebSerialAndroid',
    resetNoHid: 'dev.autoResetInfoNoWebHidAndroid',
    usbaspNoUsb: 'dev.usbaspNoWebUsbHintAndroid'
  }
};

export function getMissingCapabilityCopy(platform: PlatformHint = getPlatformHint()): MissingCapabilityCopy {
  return COPY[platform];
}

export interface ExperimentalNoteCopy {
  readonly badge: string;
  readonly note: string;
}

/**
 * i18n keys for "nobody has flashed this board from an Android device yet" (#94, M-D9), or null. Words only: the
 * buttons do not ask. A browser without the API gets the texts above instead.
 */
export function getExperimentalFlashNote(
  profile: BoardFlashProfile | undefined,
  platform: PlatformHint = getPlatformHint()
): ExperimentalNoteCopy | null {
  if (platform !== 'android' || !profile || profile.protocol === 'none' || profile.androidVerified) return null;
  const overUsb = profile.protocol === 'external-programmer';
  if (overUsb ? !profile.webUsbProgrammer || !hasCapability('usb') : !hasCapability('serial')) return null;
  return { badge: 'dev.androidBadge', note: overUsb ? 'dev.androidNoteUsb' : 'dev.androidNoteSerial' };
}
