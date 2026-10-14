// delete_entity's report (#27): what deleting a thing takes with it. Archivist
// deletes every fact the thing takes part in, on either side, 1146 included,
// and refuses the whole delete if it would leave another thing undefined but
// still mentioned (systema-relica#810). Pure, so it can be unit-tested.

/** Facts listed per section of a report; the counts are always whole. */
export const REPORT_FACTS = 25;

interface Fact {
  fact_uid: number | string;
  lh_object_uid: number | string;
  lh_object_name?: string;
  rel_type_uid: number | string;
  rel_type_name?: string;
  rh_object_uid: number | string;
  rh_object_name?: string;
  collection_uid?: number | string | null;
}

/** The UIDs to delete: a non-empty array of positive integers, each once. */
export function deleteUids(uids: unknown): number[] {
  if (!Array.isArray(uids) || uids.length === 0) {
    throw new Error("uids must be a non-empty array of entity UIDs");
  }
  for (const uid of uids) {
    if (typeof uid !== "number" || !Number.isInteger(uid) || uid <= 0) {
      throw new Error(`uids must be positive integers; got ${JSON.stringify(uid)}`);
    }
  }
  return [...new Set(uids as number[])];
}

function brief(fact: Fact) {
  return {
    fact_uid: Number(fact.fact_uid),
    lh: `${fact.lh_object_uid} ${fact.lh_object_name ?? ""}`.trim(),
    rel: `${fact.rel_type_uid} ${fact.rel_type_name ?? ""}`.trim(),
    rh: `${fact.rh_object_uid} ${fact.rh_object_name ?? ""}`.trim(),
    collection_uid: fact.collection_uid == null ? null : Number(fact.collection_uid),
  };
}

function section(facts: Fact[]) {
  return { count: facts.length, facts: facts.slice(0, REPORT_FACTS).map(brief) };
}

/**
 * One thing's report from the facts its reads answered (any order, repeats
 * allowed): its own facts (it is the LH) and other things' facts that point
 * at it (it is the RH), each sorted by fact UID.
 */
export function deleteReport(uid: number, sources: Fact[][]) {
  const byUid = new Map<number, Fact>();
  for (const fact of sources.flat()) byUid.set(Number(fact.fact_uid), fact);
  const facts = [...byUid.values()].sort((a, b) => Number(a.fact_uid) - Number(b.fact_uid));
  const own = facts.filter((fact) => Number(fact.lh_object_uid) === uid);
  const pointing = facts.filter((fact) => Number(fact.lh_object_uid) !== uid);
  const name = own[0]?.lh_object_name ?? pointing[0]?.rh_object_name;
  return {
    uid,
    ...(name !== undefined && { name }),
    factCount: facts.length,
    own: section(own),
    pointing: section(pointing),
  };
}

/**
 * The error for a confirmed delete naming a UID with no visible facts, or
 * null. Portal answers success for an unknown UID, so without this a no-op
 * would read as a delete.
 */
export function nothingToDelete(reports: { uid: number; factCount: number }[]): string | null {
  const empty = reports.filter((report) => report.factCount === 0).map((report) => report.uid);
  if (empty.length === 0) return null;
  return (
    `Nothing deleted: no fact you can see mentions ${empty.join(", ")}, so ` +
    `${empty.length === 1 ? "it doesn't exist or isn't" : "they don't exist or aren't"} visible to you. ` +
    `Leave ${empty.length === 1 ? "it" : "them"} out of uids.`
  );
}
