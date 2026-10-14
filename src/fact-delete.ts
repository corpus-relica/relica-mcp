// delete_fact and unrelate_fact (#33). Archivist makes the checks
// (systema-relica#810): a last definition is refused, a fact that is missing
// or unseen is a 404 (delete_fact) or "No fact found" (unrelate_fact).
// Kept apart from index.ts (which starts the server on import) for tests.

import { unwrapPortal } from "./search.js";

/** The fact UID to delete: a positive integer. */
export function factUid(uid: unknown): number {
  if (typeof uid !== "number" || !Number.isInteger(uid) || uid <= 0) {
    throw new Error(`fact_uid must be a positive integer; got ${JSON.stringify(uid)}`);
  }
  return uid;
}

/**
 * unrelate_fact's answer. When several visible facts share the triple,
 * Archivist deletes nothing and answers {success: false, message, matches}:
 * the agent picks one and deletes it with delete_fact, so it is data, not a
 * tool error. Any other failure (a last definition, no such fact) throws.
 */
export function unrelateAnswer<T>(data: T): T {
  const body = data as { success?: unknown; error?: unknown; message?: unknown; matches?: unknown } | null;
  if (body && typeof body === "object" && body.success === false) {
    if (Array.isArray(body.matches)) return data;
    if (!body.error && typeof body.message === "string" && body.message) {
      throw new Error(body.message);
    }
  }
  return unwrapPortal(data);
}
