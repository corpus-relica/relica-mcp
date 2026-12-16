// Pure helpers for Portal's search endpoints, kept apart from index.ts
// (which starts the server on import) so they can be unit-tested.

import { requireUid, Uid } from "./uid.js";
/** How many hits search_text asks for unless told, and at most (Portal's own max). */
export const SEARCH_DEFAULT_LIMIT = 10;
export const SEARCH_MAX_LIMIT = 100;

export interface SearchTextOptions {
  limit?: number;
  kindUid?: Uid;
  individualsOf?: Uid;
  valuesOf?: Uid;
  collectionUid?: Uid;
}

/**
 * search_text's term: `searchTerm`, or `query`, which agents reach for first
 * (and is Portal's own name for it). Both may be given only if they agree.
 */
export function searchTermOf(args: { searchTerm?: unknown; query?: unknown }): string {
  const { searchTerm, query } = args ?? {};
  const given = [searchTerm, query].filter((value) => value !== undefined && value !== null);
  if (given.length === 0) {
    throw new Error("searchTerm is required (query works too)");
  }
  if (given.length === 2 && searchTerm !== query) {
    throw new Error("Pass searchTerm or query, not two different terms");
  }
  const term = given[0];
  if (typeof term !== "string" || term.trim() === "") {
    throw new Error(`searchTerm must be a non-empty string, got ${JSON.stringify(term)}`);
  }
  return term;
}

/**
 * Query params for GET /generalSearch/hybrid (Portal's parseHybridSearchParams).
 * `kindUid` and `individualsOf` become the `constraint` / `individuals-of`
 * filter, sent as a JSON string; `collectionUid` goes as Portal's `collectionUID`.
 * Params left unset are omitted.
 */
export function buildHybridSearchParams(
  searchTerm: string,
  options: SearchTextOptions = {}
): Record<string, string | number> {
  const { limit, kindUid, individualsOf, valuesOf, collectionUid } = options;

  if (isSet(kindUid) && isSet(individualsOf)) {
    throw new Error("Pass kindUid or individualsOf, not both");
  }

  const params: Record<string, string | number> = {
    query: searchTerm,
    limit: clampLimit(limit),
  };

  if (isSet(kindUid)) {
    params.filter = JSON.stringify({ type: "constraint", uid: requireUid(kindUid, "kindUid") });
  } else if (isSet(individualsOf)) {
    params.filter = JSON.stringify({
      type: "individuals-of",
      uid: requireUid(individualsOf, "individualsOf"),
    });
  }
  if (isSet(valuesOf)) params.valuesOf = requireUid(valuesOf, "valuesOf");
  if (isSet(collectionUid)) params.collectionUID = requireUid(collectionUid, "collectionUid");

  return params;
}

function clampLimit(limit: unknown): number {
  if (!isSet(limit)) return SEARCH_DEFAULT_LIMIT;
  const n = Math.trunc(Number(limit));
  if (!Number.isFinite(n)) {
    throw new Error(`limit must be a number, got ${JSON.stringify(limit)}`);
  }
  return Math.min(Math.max(n, 1), SEARCH_MAX_LIMIT);
}

function isSet(value: unknown): boolean {
  return value !== undefined && value !== null;
}

/**
 * Portal answers every REST failure as HTTP 200 `{ success: false, error }`.
 * Throw it so the tool reports an error instead of a normal-looking result.
 * Only `success === false` counts: hybrid search answers `{ hits }` with no
 * `success` key at all.
 */
export function unwrapPortal<T>(data: T): T {
  const body = data as { success?: unknown; error?: unknown } | null;
  if (body && typeof body === "object" && body.success === false) {
    const error = body.error;
    throw new Error(
      typeof error === "string" && error
        ? error
        : `Portal request failed: ${JSON.stringify(error ?? body)}`
    );
  }
  return data;
}

/**
 * search_text's answer: Portal's hits, best first, without `sources` (each
 * retriever's own score), which the reader can't act on; `score` stays.
 */
export function toSearchResult(data: any): any {
  if (!data || !Array.isArray(data.hits)) return data;
  return {
    ...data,
    hits: data.hits.map(({ sources: _sources, ...hit }: any) => hit),
  };
}
