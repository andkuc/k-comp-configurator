// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

export type LocaleCode = 'en' | 'de' | 'sq' | string;

export interface LocaleDefinition {
  code: string;
  label: string;
  nativeName: string;
  dir?: 'ltr' | 'rtl';
  strings: Record<string, string>;
  categories?: Record<string, string>;
}
