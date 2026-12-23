// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Wake Lock Binding (#94): app-wide, because an open port and a running upload survive switching the workspace
import { createWakeLock, deviceSession, needsWakeLock } from '../services';
import { getSizeClass, hasFinePointer, onSizeClassChange, onViewportChange } from './layout/viewport';

/** A desktop with a mouse keeps its own power settings (concept §8.8); tablets in landscape get the lock. */
const isDesktop = (): boolean => getSizeClass() === 'expanded' && hasFinePointer();

export function bindDeviceWakeLock(): () => void {
  const lock = createWakeLock({ isVisible: () => document.visibilityState !== 'hidden' });
  let needed = needsWakeLock(deviceSession.getSnapshot());
  let desktop = isDesktop();
  const sync = (): void => lock.setWanted(needed && !desktop);
  const onDeviceClassChange = (): void => {
    desktop = isDesktop();
    sync();
  };
  const onVisibility = (): void => lock.onVisibilityChange();

  document.addEventListener('visibilitychange', onVisibility);
  const unsubs = [
    deviceSession.subscribe((snap) => {
      needed = needsWakeLock(snap);
      sync();
    }),
    onSizeClassChange(onDeviceClassChange),
    onViewportChange('finePointer', onDeviceClassChange)
  ];
  sync();
  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    unsubs.forEach((off) => off());
    lock.setWanted(false);
  };
}
