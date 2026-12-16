// UIDs are text (systema-relica-public#36): digits ("730044", at most
// 9007199254740991, no leading zero) or, for a number value, # and the number
// as written ("#34E-1" is 3.4, "#340E-2" is 3.40: two numbers). Portal
// refuses a UID sent as a JSON number, and a UID is never turned into one:
// Number("#34E-1") is NaN, and a big digit UID loses digits.
// The rules are @relica/types' (uid.ts, uid-predicates.ts); uid.test.mjs
// checks this copy against its edge cases (test/fixtures/uid-edge-cases.json).

export type Uid = string;

export const MAX_DIGIT_UID = "9007199254740991";
const DIGIT_UID = /^[1-9][0-9]{0,15}$/;
const NUMBER_UID = /^#(?:0|-?[1-9][0-9]{0,39})(?:E-[1-9][0-9]?)?$/;

/** A JSON Schema `pattern` for a UID (the size limit is checked in code). */
export const UID_PATTERN = "^(?:[1-9][0-9]{0,15}|#(?:0|-?[1-9][0-9]{0,39})(?:E-[1-9][0-9]?)?)$";

/** What a UID looks like, said once, at the end of every UID parameter's description. */
export const UID_TEXT = 'A UID is text: digits ("730044"), or # and a number for a number value ("#34E-1" is 3.4).';

export function isDigitUid(value: unknown): value is Uid {
  return (
    typeof value === "string" &&
    DIGIT_UID.test(value) &&
    (value.length < MAX_DIGIT_UID.length || value <= MAX_DIGIT_UID)
  );
}

export function isNumberUid(value: unknown): value is Uid {
  return typeof value === "string" && NUMBER_UID.test(value);
}

export function isUid(value: unknown): value is Uid {
  return isDigitUid(value) || isNumberUid(value);
}

/** A UID in a URL path: a bare # would start the fragment and cut the UID off. */
export function pathUid(uid: Uid): string {
  return encodeURIComponent(uid);
}

/** Digit UIDs first, then # numbers; each shorter first, then as text. */
export function compareUids(a: Uid, b: Uid): number {
  const hashA = a.startsWith("#") ? 1 : 0;
  const hashB = b.startsWith("#") ? 1 : 0;
  if (hashA !== hashB) return hashA - hashB;
  if (a.length !== b.length) return a.length - b.length;
  return a === b ? 0 : a < b ? -1 : 1;
}

/** Why `value` isn't a UID, for the error a tool call gets. */
export function notAUid(name: string, value: unknown): string {
  if (typeof value === "number") {
    return `${name} must be text, not a number: send "${value}" in quotes. ${UID_TEXT}`;
  }
  return `${name} must be a UID; got ${JSON.stringify(value)}. ${UID_TEXT}`;
}

/** `value` as a UID, or an error naming the argument. */
export function requireUid(value: unknown, name: string): Uid {
  if (!isUid(value)) throw new Error(notAUid(name, value));
  return value;
}

/** A UID parameter's schema. */
export function uidSchema(description: string) {
  return { type: "string", pattern: UID_PATTERN, description: `${description}. ${UID_TEXT}` };
}

/** A list-of-UIDs parameter's schema. */
export function uidListSchema(description: string) {
  return {
    type: "array",
    items: { type: "string", pattern: UID_PATTERN },
    description: `${description}. ${UID_TEXT}`,
  };
}

type Schema = {
  type?: unknown;
  pattern?: unknown;
  properties?: Record<string, Schema | undefined>;
  items?: Schema;
};

/**
 * The first argument that a UID parameter of `schema` (UID_PATTERN, at any
 * depth: properties and array items) holds but that isn't a UID, as an error,
 * or undefined. An absent or null optional argument is fine.
 */
export function uidArgError(schema: Schema, value: unknown, path = "arguments"): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (schema.pattern === UID_PATTERN) {
    return isUid(value) ? undefined : notAUid(path, value);
  }
  if (schema.items && Array.isArray(value)) {
    for (const [i, item] of value.entries()) {
      const error = uidArgError(schema.items, item, `${path}[${i}]`);
      if (error) return error;
    }
    return undefined;
  }
  if (schema.properties && typeof value === "object" && !Array.isArray(value)) {
    for (const [key, sub] of Object.entries(schema.properties)) {
      if (!sub) continue;
      const error = uidArgError(sub, (value as Record<string, unknown>)[key], path === "arguments" ? key : `${path}.${key}`);
      if (error) return error;
    }
  }
  return undefined;
}
