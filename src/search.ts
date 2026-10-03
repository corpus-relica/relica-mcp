// Pure helpers for Portal's search endpoints, kept apart from index.ts
// (which starts the server on import) so they can be unit-tested.

/** How many hits search_text asks for unless told, and at most (Portal's own max). */
export const SEARCH_DEFAULT_LIMIT = 10;
export const SEARCH_MAX_LIMIT = 100;

export interface SearchTextOptions {
  limit?: number;
  kindUID?: number;
  individualsOf?: number;
  valuesOf?: number;
  collectionUID?: number;
}

/**
 * Query params for GET /generalSearch/hybrid (Portal's parseHybridSearchParams).
 * `kindUID` and `individualsOf` become the `constraint` / `individuals-of`
 * filter, sent as a JSON string; params left unset are omitted.
 */
export function buildHybridSearchParams(
  searchTerm: string,
  options: SearchTextOptions = {}
): Record<string, string | number> {
  const { limit, kindUID, individualsOf, valuesOf, collectionUID } = options;

  if (isSet(kindUID) && isSet(individualsOf)) {
    throw new Error("Pass kindUID or individualsOf, not both");
  }

  const params: Record<string, string | number> = {
    query: searchTerm,
    limit: clampLimit(limit),
  };

  if (isSet(kindUID)) {
    params.filter = JSON.stringify({ type: "constraint", uid: Number(kindUID) });
  } else if (isSet(individualsOf)) {
    params.filter = JSON.stringify({
      type: "individuals-of",
      uid: Number(individualsOf),
    });
  }
  if (isSet(valuesOf)) params.valuesOf = Number(valuesOf);
  if (isSet(collectionUID)) params.collectionUID = Number(collectionUID);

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
