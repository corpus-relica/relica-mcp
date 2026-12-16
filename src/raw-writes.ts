// The raw write tools, which skip the checks the modelling forms and the
// method runtime make. They are hidden unless RELICA_MCP_RAW_WRITES is set,
// so an agent writes through submit_model or the method scripts (#26).
// Kept apart from index.ts (which starts the server on import) for tests.

/** Each raw write tool, with the checked way to do what it does. */
const RAW_WRITES: Record<string, string> = {
  relate_fact:
    "relate individuals with a method (list_methods, dry_run_script, commit_script); define vocabulary with preview_model then submit_model",
  unrelate_fact:
    "remove with a method (disconnect, removePart, removeAspect, ...) or change with reclassify / changeSupertype, through dry_run_script then commit_script",
  submit_fact_batch:
    "write a form payload with preview_model then submit_model, or several method calls with dry_run_script then commit_script",
  scaffold_model: "preview a form payload with preview_model, then write it with submit_model",
  persist_model: "write a previewed form payload with submit_model",
  delete_entity:
    "remove a part, aspect or link with a method (disconnect, removePart, removeAspect, ...) or change a definition with reclassify / changeSupertype, through dry_run_script then commit_script",
  delete_fact:
    "remove a part, aspect or link with a method (disconnect, removePart, removeAspect, ...) or change a definition with reclassify / changeSupertype, through dry_run_script then commit_script",
};

export const RAW_WRITE_TOOLS: string[] = Object.keys(RAW_WRITES);

/** True when RELICA_MCP_RAW_WRITES is "1" or "true". */
export function rawWritesEnabled(env: Record<string, string | undefined>): boolean {
  const value = env.RELICA_MCP_RAW_WRITES?.trim().toLowerCase();
  return value === "1" || value === "true";
}

export function isRawWrite(name: string): boolean {
  return Object.hasOwn(RAW_WRITES, name);
}

/** The tools to list: all of them with raw writes on, otherwise all but the raw ones. */
export function visibleTools<T extends { name: string }>(tools: T[], rawWrites: boolean): T[] {
  return rawWrites ? tools : tools.filter((tool) => !isRawWrite(tool.name));
}

/** The error for a raw write called while they're off, naming the checked way. */
export function rawWriteRefusal(name: string): string {
  return `${name} is a raw write, off unless the server runs with RELICA_MCP_RAW_WRITES=1. Instead, ${RAW_WRITES[name]}.`;
}
