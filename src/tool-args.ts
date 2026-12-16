// Refuses a tool call's top-level arguments that its inputSchema doesn't
// define. A handler reads only the keys it knows, so a filter spelt in the
// wrong case was dropped and the call answered unfiltered (#41).
// Kept apart from index.ts (which starts the server on import) for tests.
import { FIXED_FIELDS } from "./method-authoring.js";

export interface ToolSchema {
  name: string;
  inputSchema: { properties?: Record<string, unknown> };
}

/**
 * Keys a tool doesn't define but takes in order to refuse them itself, with
 * a message saying what to do instead (buildDefineBody, buildUpdateBody).
 */
export const TOOL_REFUSES: Record<string, readonly string[]> = {
  define_method: ["methodUid"],
  update_method: FIXED_FIELDS,
};

/** The error for args the tool doesn't define, or undefined when all are known. */
export function unknownArgError(tool: ToolSchema, args: unknown): string | undefined {
  if (args === undefined || args === null || typeof args !== "object") return undefined;
  const props = Object.keys(tool.inputSchema.properties ?? {});
  const refusedByTool = TOOL_REFUSES[tool.name] ?? [];
  const unknown = Object.keys(args).filter((key) => !props.includes(key) && !refusedByTool.includes(key));
  if (unknown.length === 0) return undefined;

  const caseMatch = (key: string) => props.find((p) => p.toLowerCase() === key.toLowerCase());
  const takes = props.length > 0 ? `it takes ${props.join(", ")}` : "it takes no params";
  if (unknown.length === 1) {
    const [key] = unknown;
    const match = caseMatch(key);
    return `unknown param ${key} for ${tool.name}; ${match ? `did you mean ${match}?` : takes}`;
  }
  const named = unknown.map((key) => {
    const match = caseMatch(key);
    return match ? `${key} (did you mean ${match}?)` : key;
  });
  return `unknown params ${named.join(", ")} for ${tool.name}; ${takes}`;
}
