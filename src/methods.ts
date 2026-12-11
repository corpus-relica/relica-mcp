// Pure helpers for the method-script tools (dry_run_script, commit_script),
// kept apart from index.ts (which starts the server on import) so they can be
// unit-tested.

import { requireUid, Uid } from "./uid.js";
/** At most this many steps per script (websocket-contracts MAX_SCRIPT_STEPS). */
export const MAX_SCRIPT_STEPS = 500;

export interface ScriptBody {
  steps: unknown[];
  collectionUid?: Uid;
  key?: string;
}

/**
 * Body for POST /method/dry-run-script: `{steps, collectionUid?}`. Refuses an
 * empty or oversized script before the round trip; Portal checks each step's
 * shape (400), so steps are passed on as given.
 */
export function buildScriptBody(steps: unknown, collectionUid?: unknown): ScriptBody {
  if (!Array.isArray(steps) || steps.length === 0) {
    throw new Error("steps must be a non-empty array of {let?, target, method, args?}");
  }
  if (steps.length > MAX_SCRIPT_STEPS) {
    throw new Error(
      `A script takes at most ${MAX_SCRIPT_STEPS} steps; this one has ${steps.length}`
    );
  }
  const body: ScriptBody = { steps };
  if (collectionUid !== undefined && collectionUid !== null) {
    body.collectionUid = requireUid(collectionUid, "collectionUid");
  }
  return body;
}

/**
 * Body for POST /method/commit-script: the dry-run body plus the dry run's
 * `key`, which is required.
 */
export function buildCommitBody(
  steps: unknown,
  collectionUid: unknown,
  key: unknown
): ScriptBody {
  if (typeof key !== "string" || key.length === 0) {
    throw new Error("key is required: the `key` from dry_run_script's answer for these same steps");
  }
  return { ...buildScriptBody(steps, collectionUid), key };
}
