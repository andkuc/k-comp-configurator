// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Building blocks to describe a file format field by field (#211). A description reads a value from outside: what fits comes back
// as a copy of its own with the right type, what does not is a `FormatError` with its place. Fields nobody has described are left
// out. `tsc` compares a description with the interface it belongs to, so none can miss a field.
//
// Human text may be anything, markup included: whoever shows it escapes it. An ID is only letters, digits and `_ . : + -`.

type SimpleKind = 'text' | 'id' | 'number' | 'flag' | 'value' | 'color' | 'i2cAddress';
/** What should have stood there. The UI has a text for each (`format.expected.*`). */
export type Expected = SimpleKind | 'choice' | 'list' | 'filledList' | 'object';

export class FormatError extends Error {
  /** Where in the document, such as `nodes[0].shield.parts[3].rotationDeg`; empty for the document itself. */
  readonly place: string;
  readonly expected: Expected;
  /** All that would be allowed there, if that is a short list. */
  readonly choices: ReadonlyArray<string | number | boolean>;

  constructor(place: string, expected: Expected, choices: ReadonlyArray<string | number | boolean> = []) {
    super(`${place || 'document'}: ${expected} expected${choices.length ? ` (${choices.join(', ')})` : ''}`);
    this.name = 'FormatError';
    this.place = place;
    this.expected = expected;
    this.choices = choices;
  }
}

/** Lets a test walk through a whole format and put something wrong into every field. */
export type ShapeInfo =
  | { readonly kind: SimpleKind }
  | { readonly kind: 'choice'; readonly choices: ReadonlyArray<string | number | boolean> }
  | { readonly kind: 'list' | 'record' | 'optional' | 'orNull'; readonly of: Shape<unknown> }
  | { readonly kind: 'object'; readonly fields: Readonly<Record<string, Shape<unknown>>> }
  | { readonly kind: 'variants'; readonly key: string; readonly cases: Readonly<Record<string, Shape<unknown>>> };

export interface Shape<T> {
  /** The value as it may go into the project. Throws a `FormatError` when it is something else. */
  readonly read: (raw: unknown, place: string) => T;
  readonly info: ShapeInfo;
}

/** A field that may be missing. Only a field that is optional in the interface takes one, and it takes nothing else. */
export interface OptionalShape<T> extends Shape<T | undefined> {
  readonly isOptional: true;
}

type Fields<T> = { readonly [K in keyof T]-?: undefined extends T[K] ? OptionalShape<Exclude<T[K], undefined>> : Shape<T[K]> };

function isRecord(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw);
}

function simple<T>(kind: SimpleKind, fits: (raw: unknown) => boolean): Shape<T> {
  return {
    info: { kind },
    read: (raw, place) => {
      if (!fits(raw)) throw new FormatError(place, kind);
      return raw as T;
    }
  };
}

/** `constructor` and the like are names every object knows, so a look into a table would find something. */
const ID_PATTERN = /^[A-Za-z0-9_.:+-]{1,120}$/;
const isId = (raw: unknown): boolean => typeof raw === 'string' && ID_PATTERN.test(raw) && !(raw in Object.prototype);

export const text = (): Shape<string> => simple('text', (raw) => typeof raw === 'string');
export const id = (): Shape<string> => simple('id', isId);
export const number = (): Shape<number> => simple('number', Number.isFinite);
export const flag = (): Shape<boolean> => simple('flag', (raw) => typeof raw === 'boolean');
/** A parameter of a part or a setting of a code block. */
export const value = (): Shape<string | number | boolean> =>
  simple('value', (raw) => typeof raw === 'string' || typeof raw === 'boolean' || Number.isFinite(raw));
export const color = (): Shape<string> => simple('color', (raw) => typeof raw === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(raw));
export const i2cAddress = (): Shape<string> => simple('i2cAddress', (raw) => typeof raw === 'string' && /^0x[0-7][0-9a-f]$/i.test(raw));

function pick<T extends string | number | boolean>(choices: ReadonlyArray<T>): Shape<T> {
  return {
    info: { kind: 'choice', choices },
    read: (raw, place) => {
      const found = choices.find((choice) => choice === raw);
      if (found === undefined) throw new FormatError(place, 'choice', choices);
      return found;
    }
  };
}

export const exactly = <const T extends string | number | boolean>(only: T): Shape<T> => pick([only]);
/** One of a few names, such as `choice({ top: true, bottom: true })`. `tsc` wants to see all names of the type, not one more or less. */
export const choice = <T extends string>(names: Readonly<Record<NoInfer<T>, true>>): Shape<T> => pick(Object.keys(names) as T[]);
export const numberChoice = <T extends number>(numbers: Readonly<Record<NoInfer<T>, true>>): Shape<T> => pick(Object.keys(numbers).map(Number) as T[]);
/** One of the names in a list the app keeps anyway. */
export const oneOf = <T extends string>(names: ReadonlyArray<T>): Shape<T> => pick(names);

export const optional = <T>(of: Shape<T>): OptionalShape<T> => ({
  isOptional: true,
  info: { kind: 'optional', of },
  read: (raw, place) => (raw === undefined ? undefined : of.read(raw, place))
});

export const orNull = <T>(of: Shape<T>): Shape<T | null> => ({
  info: { kind: 'orNull', of },
  read: (raw, place) => (raw === null ? null : of.read(raw, place))
});

export const list = <T>(of: Shape<T>): Shape<T[]> => ({
  info: { kind: 'list', of },
  read: (raw, place) => {
    if (!Array.isArray(raw)) throw new FormatError(place, 'list');
    return raw.map((item, i) => of.read(item, `${place}[${i}]`));
  }
});

export const filledList = <T>(of: Shape<T>): Shape<T[]> => ({
  info: { kind: 'list', of },
  read: (raw, place) => {
    if (!Array.isArray(raw) || !raw.length) throw new FormatError(place, 'filledList');
    return list(of).read(raw, place);
  }
});

/** A table: ID → value. */
export const record = <T>(of: Shape<T>): Shape<Record<string, T>> => ({
  info: { kind: 'record', of },
  read: (raw, place) => {
    if (!isRecord(raw)) throw new FormatError(place, 'object');
    return Object.fromEntries(Object.entries(raw).map(([key, item]) => [id().read(key, `${place}[${JSON.stringify(key.slice(0, 40))}]`), of.read(item, `${place}.${key}`)]));
  }
});

export const object = <T>(fields: Fields<T>): Shape<T> => ({
  info: { kind: 'object', fields },
  read: (raw, place) => {
    if (!isRecord(raw)) throw new FormatError(place, 'object');
    const out: Record<string, unknown> = {};
    for (const [name, shape] of Object.entries<Shape<unknown>>(fields)) {
      const item = shape.read(raw[name], place ? `${place}.${name}` : name);
      if (item !== undefined) out[name] = item;
    }
    return out as T;
  }
});

/** Objects of several kinds: the field `key` says which one it is. */
export const variants = <T extends Readonly<Record<K, string>>, K extends string>(
  key: K,
  cases: { readonly [V in T[K]]: Shape<Extract<T, Readonly<Record<K, V>>>> }
): Shape<T> => {
  const shapes = cases as Readonly<Record<string, Shape<T>>>;
  return {
    info: { kind: 'variants', key, cases: shapes },
    read: (raw, place) => {
      if (!isRecord(raw)) throw new FormatError(place, 'object');
      return shapes[pick(Object.keys(shapes)).read(raw[key], `${place}.${key}`)].read(raw, place);
    }
  };
};
