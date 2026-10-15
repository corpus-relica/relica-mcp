// Pure helpers for the method-authoring tools (preview_method, define_method,
// update_method, remove_method; #9 over systema-relica#1327), kept apart from
// index.ts (which starts the server on import) so they can be unit-tested.
// The shapes are snapshots of MethodDefineInput / MethodUpdateInput
// (websocket-contracts/src/services/archivist/method.ts).

export type AuthorAction = "define" | "update" | "remove";

interface ParamDef {
  name: string;
  type: string;
  required: boolean;
  description?: string;
}

interface ReturnEntry {
  key: string;
  description?: string;
}

export interface DefineBody {
  name: string;
  kindUid: number;
  params: ParamDef[];
  dsl: string;
  returns?: ReturnEntry[];
  description?: string;
  isStatic?: boolean;
}

export interface UpdateBody {
  dsl?: string;
  params?: ParamDef[];
  returns?: ReturnEntry[];
  description?: string;
}

/** A preview request: where to POST it and with what. */
export interface PreviewRequest {
  path: string;
  body?: DefineBody | UpdateBody;
}

type Args = Record<string, unknown>;

const UPDATE_FIELDS = ["dsl", "params", "returns", "description"] as const;
/** What an update can't change; buildUpdateBody refuses them by name. */
export const FIXED_FIELDS = ["name", "kindUid", "isStatic"] as const;

function positiveInt(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new Error(`${field} must be a positive integer, got ${JSON.stringify(value)}`);
  }
  return value;
}

function nonEmptyString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${field} must be a non-empty string`);
  }
  return value;
}

function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new Error(`${field} must be a string`);
  return value;
}

function paramDefs(value: unknown): ParamDef[] {
  if (!Array.isArray(value)) {
    throw new Error("params must be an array of {name, type, required, description?} ([] for none)");
  }
  value.forEach((p, i) => {
    const ok =
      p !== null &&
      typeof p === "object" &&
      typeof p.name === "string" &&
      p.name.length > 0 &&
      typeof p.type === "string" &&
      typeof p.required === "boolean" &&
      (p.description === undefined || typeof p.description === "string");
    if (!ok) {
      throw new Error(
        `params[${i}] must be {name, type, required: boolean, description?}, got ${JSON.stringify(p)}`
      );
    }
  });
  return value as ParamDef[];
}

function returnEntries(value: unknown): ReturnEntry[] | undefined {
  if (value === undefined || value === null) return undefined;
  const ok =
    Array.isArray(value) &&
    value.every(
      (r) =>
        r !== null &&
        typeof r === "object" &&
        typeof r.key === "string" &&
        r.key.length > 0 &&
        (r.description === undefined || typeof r.description === "string")
    );
  if (!ok) throw new Error("returns must be an array of {key, description?}");
  return value as ReturnEntry[];
}

/** The method UID an update or remove names: a positive integer. */
export function methodUid(uid: unknown): number {
  return positiveInt(uid, "methodUid");
}

/** The preview's key, which every write needs. */
export function requireKey(key: unknown): string {
  if (typeof key !== "string" || key.length === 0) {
    throw new Error(
      "key is required: the `key` from preview_method's answer for this same input (it has one only when nothing refuses)"
    );
  }
  return key;
}

/** Body for POST /method/preview-define and /method/define (without the key). */
export function buildDefineBody(args: Args): DefineBody {
  if (args.methodUid !== undefined && args.methodUid !== null) {
    throw new Error("methodUid is for update and remove; a define names the kind with kindUid");
  }
  const body: DefineBody = {
    name: nonEmptyString(args.name, "name"),
    kindUid: positiveInt(args.kindUid, "kindUid"),
    params: paramDefs(args.params),
    dsl: nonEmptyString(args.dsl, "dsl"),
  };
  const returns = returnEntries(args.returns);
  if (returns) body.returns = returns;
  const description = optionalString(args.description, "description");
  if (description !== undefined) body.description = description;
  if (args.isStatic !== undefined && args.isStatic !== null) {
    if (typeof args.isStatic !== "boolean") throw new Error("isStatic must be a boolean");
    body.isStatic = args.isStatic;
  }
  return body;
}

/**
 * Body for POST /method/:uid/preview-update and PATCH /method/:uid (without
 * the key): what changes. Name, kind and side can't change.
 */
export function buildUpdateBody(args: Args): UpdateBody {
  const fixed = FIXED_FIELDS.filter((f) => args[f] !== undefined && args[f] !== null);
  if (fixed.length > 0) {
    throw new Error(
      `An update can't change ${fixed.join(", ")}: remove the method and define it again`
    );
  }
  if (!UPDATE_FIELDS.some((f) => args[f] !== undefined && args[f] !== null)) {
    throw new Error("An update needs at least one of dsl, params, returns, description");
  }
  const body: UpdateBody = {};
  if (args.dsl !== undefined && args.dsl !== null) body.dsl = nonEmptyString(args.dsl, "dsl");
  if (args.params !== undefined && args.params !== null) body.params = paramDefs(args.params);
  const returns = returnEntries(args.returns);
  if (returns) body.returns = returns;
  const description = optionalString(args.description, "description");
  if (description !== undefined) body.description = description;
  return body;
}

/** Where a preview goes, and its body, for each action. */
export function previewRequest(action: unknown, args: Args): PreviewRequest {
  switch (action) {
    case "define":
      return { path: "/method/preview-define", body: buildDefineBody(args) };
    case "update":
      return {
        path: `/method/${methodUid(args.methodUid)}/preview-update`,
        body: buildUpdateBody(args),
      };
    case "remove":
      return { path: `/method/${methodUid(args.methodUid)}/preview-remove` };
    default:
      throw new Error(`action must be define, update or remove, got ${JSON.stringify(action)}`);
  }
}
