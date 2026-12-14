// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Minimal Standalone TypeScript Declarations for Browser WebUSB (Zero External @types Package)

export interface WebUsbDeviceFilter {
  vendorId?: number;
  productId?: number;
  classCode?: number;
  subclassCode?: number;
  protocolCode?: number;
  serialNumber?: string;
}

export interface WebUsbControlTransferParams {
  requestType: 'standard' | 'class' | 'vendor';
  recipient: 'device' | 'interface' | 'endpoint' | 'other';
  request: number;
  value: number;
  index: number;
}

export interface WebUsbInTransferResult {
  readonly status: 'ok' | 'stall' | 'babble';
  readonly data?: DataView;
}

export interface WebUsbOutTransferResult {
  readonly status: 'ok' | 'stall';
  readonly bytesWritten: number;
}

export interface WebUsbDeviceLike {
  readonly opened: boolean;
  readonly vendorId: number;
  readonly productId: number;
  readonly productName?: string;
  readonly manufacturerName?: string;
  readonly configuration?: { readonly configurationValue: number } | null;
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(configurationValue: number): Promise<void>;
  claimInterface(interfaceNumber: number): Promise<void>;
  releaseInterface?(interfaceNumber: number): Promise<void>;
  controlTransferIn(setup: WebUsbControlTransferParams, length: number): Promise<WebUsbInTransferResult>;
  controlTransferOut(
    setup: WebUsbControlTransferParams,
    data?: BufferSource
  ): Promise<WebUsbOutTransferResult>;
}

export interface WebUsbNavigatorApi {
  getDevices(): Promise<WebUsbDeviceLike[]>;
  requestDevice(options: { filters: WebUsbDeviceFilter[] }): Promise<WebUsbDeviceLike>;
}

export function getNavigatorUsb(): WebUsbNavigatorApi | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as unknown as { usb?: WebUsbNavigatorApi };
  return nav.usb && typeof nav.usb.getDevices === 'function' && typeof nav.usb.requestDevice === 'function'
    ? nav.usb
    : null;
}

export function isWebUsbAvailable(): boolean {
  return getNavigatorUsb() !== null;
}
