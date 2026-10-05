// Pure helpers for the modelling form payloads preview_model sends, kept
// apart from index.ts (which starts the server on import) so they can be
// unit-tested.
import { MODELLING_SCHEMAS } from "./modelling-schemas.js";

/** Every `modelType` Clarity2's preview accepts (MODELLING_PAYLOAD_SCHEMAS keys). */
export const MODEL_TYPES: string[] = Object.keys(MODELLING_SCHEMAS);

function assertModelType(modelType: unknown): asserts modelType is string {
  if (typeof modelType !== "string" || !Object.hasOwn(MODELLING_SCHEMAS, modelType)) {
    throw new Error(
      `Unknown modelType ${JSON.stringify(modelType)}; expected one of: ${MODEL_TYPES.join(", ")}`
    );
  }
}

/**
 * Body for POST /model/preview: the payload, tagged with its `modelType`
 * (Clarity2 checks the shape against the schema the tag names). A payload
 * that already carries a different tag is refused rather than overwritten.
 */
export function buildPreviewBody(
  modelType: unknown,
  payload: unknown
): { model: Record<string, unknown> } {
  assertModelType(modelType);
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("payload must be an object");
  }
  const tag = (payload as { modelType?: unknown }).modelType;
  if (tag !== undefined && tag !== modelType) {
    throw new Error(
      `payload.modelType ${JSON.stringify(tag)} doesn't match modelType ${JSON.stringify(modelType)}`
    );
  }
  return { model: { ...payload, modelType } };
}

/** The first paragraph of a type's description, on one line. */
function summary(description: string): string {
  return description.split(/\n\s*\n/)[0].replace(/\s+/g, " ").trim();
}

/**
 * describe_model_type's answer: with a `modelType`, its full description
 * and JSON Schema; without one, every type with a one-paragraph summary.
 */
export function describeModelType(modelType?: unknown): unknown {
  if (modelType === undefined || modelType === null || modelType === "") {
    return {
      modelTypes: MODEL_TYPES.map((type) => ({
        modelType: type,
        summary: summary(MODELLING_SCHEMAS[type].description),
      })),
    };
  }
  assertModelType(modelType);
  const { description, schema } = MODELLING_SCHEMAS[modelType];
  return { modelType, description, schema };
}
