// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Reading the number fields of the Shield view (#144, #145, #146)

/**
 * The number in a field that has sent `change`. `null` is no input: the field is empty or has half a number like "-", which the
 * browser reports as empty too, and it shows the stored value again. That is the one it was drawn with, so whatever stores a new
 * value has to draw the field again.
 */
export function readNumberField(ev: Event): number | null {
  return read(ev, Number.isFinite);
}

/** For a width, a size or a distance: 0 or less is no input either. */
export function readPositiveField(ev: Event): number | null {
  return read(ev, (value) => Number.isFinite(value) && value > 0);
}

function read(ev: Event, isInput: (value: number) => boolean): number | null {
  const field = ev.currentTarget as HTMLInputElement;
  const value = Number(field.value);
  if (field.value !== '' && isInput(value)) return value;
  field.value = field.defaultValue;
  return null;
}
