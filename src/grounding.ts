// The grounding guard for unrelate_fact (#26 A6): a thing is grounded by the
// facts that define it, a specialization (1146), a classification (1225) or
// a subtype of either, with the thing as LH (1726 qualification is a subtype
// of 1146). Deleting the last one leaves it ungrounded, and validation then
// refuses new facts about it. A stopgap until Archivist refuses such deletes
// (systema-relica#810). Pure, so it can be unit-tested.

/** The relations whose cones define a thing. */
export const DEFINING_ROOTS = [1146, 1225];

interface Fact {
  fact_uid?: number | string;
  lh_object_uid: number | string;
  lh_object_name?: string;
  rel_type_uid: number | string;
  rel_type_name?: string;
  rh_object_uid: number | string;
  rh_object_name?: string;
}

/**
 * The defining relations: the roots, plus every relation in their subtype
 * cones (GET /fact/subtypes-cone answers the 1146 facts below a root, so
 * each fact's LH is a subtype).
 */
export function definingRelations(cones: Fact[][]): Set<number> {
  const relations = new Set(DEFINING_ROOTS);
  for (const cone of cones) {
    for (const fact of cone) relations.add(Number(fact.lh_object_uid));
  }
  return relations;
}

/**
 * Why unrelate_fact must not delete this triple, or null when it may: the
 * triple is a defining fact of its LH and no other defining fact of the LH
 * is visible. `definingFacts` are the LH's visible facts in the defining
 * cones. A triple that matches nothing is left to Portal.
 */
export function ungroundingRefusal(
  triple: { lh_object_uid: number; rel_type_uid: number; rh_object_uid: number },
  relations: Set<number>,
  definingFacts: Fact[]
): string | null {
  const lh = Number(triple.lh_object_uid);
  const rel = Number(triple.rel_type_uid);
  const rh = Number(triple.rh_object_uid);
  if (!relations.has(rel)) return null;
  const own = definingFacts.filter((fact) => Number(fact.lh_object_uid) === lh);
  const match = own.find(
    (fact) => Number(fact.rel_type_uid) === rel && Number(fact.rh_object_uid) === rh
  );
  if (!match) return null;
  if (own.length > 1) return null;
  const lhName = match.lh_object_name || String(lh);
  const fact = `${lhName} ${match.rel_type_name || rel} ${match.rh_object_name || rh}`;
  return (
    `Refused: "${fact}" (${lh} ${rel} ${rh}) is the last fact you can see that defines ` +
    `${lhName}. Without it, ${lhName} has no supertype or classification and new facts ` +
    `about it are refused. Change it instead with a method (reclassify for an individual, ` +
    `changeSupertype for a kind) through dry_run_script then commit_script, or pass ` +
    `confirmUngrounding: true to delete it anyway.`
  );
}
