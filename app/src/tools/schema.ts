// The input rules of a tool, as JSON Schema (draft 2020-12) object literals, and a hand-written check of an input against
// them. Only the keywords the tools use are understood: type, properties, required, additionalProperties, enum, minimum,
// maximum, minItems, maxItems, items, minLength, maxLength.

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export type SchemaType = "object" | "string" | "integer" | "number" | "array" | "boolean" | "null";

export interface JsonSchema {
  /** One type, or a list of types for a field that may also be `null` (`["string", "null"]`). */
  type?: SchemaType | SchemaType[];
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean;
  enum?: JsonValue[];
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  items?: JsonSchema;
  default?: JsonValue;
  $schema?: string;
}

/** What an MCP client may assume about a tool (MCP tool annotations). */
export interface ToolAnnotations {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

/** The annotations of a tool that only reads. */
export const READS: ToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

/** The annotations of a tool that changes something and destroys nothing. */
export const WRITES: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};

/** What a model is told about one tool. */
export interface ToolInfo {
  /** Absent for a tool that only reads (the list then says read-only). */
  annotations?: ToolAnnotations;
  name: string;
  /** One paragraph written for a model. */
  description: string;
  /** Schema of the input; always an object. */
  inputSchema: JsonSchema & { type: "object" };
}

export const SCHEMA_DIALECT = "https://json-schema.org/draft/2020-12/schema";

const kindOf = (value: unknown): string =>
  value === null
    ? "null"
    : Array.isArray(value)
      ? "a list"
      : typeof value === "object"
        ? "an object"
        : `a ${typeof value}`;

/**
 * The first thing wrong with `value` against `schema`, as a sentence that names the field; null when it fits. `where` is
 * the field's name ("the input" for the whole).
 */
export function checkInput(schema: JsonSchema, value: unknown, where = "The input"): string | null {
  if (Array.isArray(schema.type)) {
    // a list of types: `null` where the list names it, otherwise the first other type that fits
    if (value === null && schema.type.includes("null")) return null;
    const others = schema.type.filter((t) => t !== "null");
    let first: string | null = null;
    for (const t of others) {
      const problem = checkInput({ ...schema, type: t }, value, where);
      if (problem === null) return null;
      first ??= problem;
    }
    return first;
  }
  switch (schema.type) {
    case "null":
      return value === null ? null : `${where} must be null, not ${kindOf(value)}.`;
    case "object": {
      if (typeof value !== "object" || value === null || Array.isArray(value))
        return `${where} must be an object, not ${kindOf(value)}.`;
      const fields = value as Record<string, unknown>;
      for (const name of schema.required ?? [])
        if (fields[name] === undefined) return `The field "${name}" is missing.`;
      const known = schema.properties ?? {};
      for (const [name, field] of Object.entries(fields)) {
        const rule = known[name];
        if (!rule) {
          if (schema.additionalProperties === false) return `The field "${name}" is not known to this tool.`;
          continue;
        }
        if (field === undefined) continue;
        const problem = checkInput(rule, field, `The field "${name}"`);
        if (problem) return problem;
      }
      return null;
    }
    case "string": {
      if (typeof value !== "string") return `${where} must be a string, not ${kindOf(value)}.`;
      if (schema.minLength !== undefined && value.trim().length < schema.minLength)
        return `${where} must not be empty.`;
      if (schema.maxLength !== undefined && value.length > schema.maxLength)
        return `${where} is too long: at most ${schema.maxLength} characters.`;
      return enumProblem(schema, value, where);
    }
    case "integer":
    case "number": {
      if (typeof value !== "number" || !Number.isFinite(value))
        return `${where} must be a number, not ${kindOf(value)}.`;
      if (schema.type === "integer" && !Number.isInteger(value)) return `${where} must be a whole number.`;
      if (schema.minimum !== undefined && value < schema.minimum)
        return `${where} must be at least ${schema.minimum}.`;
      if (schema.maximum !== undefined && value > schema.maximum)
        return `${where} must be at most ${schema.maximum}.`;
      return null;
    }
    case "boolean":
      return typeof value === "boolean" ? null : `${where} must be true or false, not ${kindOf(value)}.`;
    case "array": {
      if (!Array.isArray(value)) return `${where} must be a list, not ${kindOf(value)}.`;
      if (schema.minItems !== undefined && value.length < schema.minItems)
        return `${where} must hold at least ${schema.minItems} ${schema.minItems === 1 ? "entry" : "entries"}.`;
      if (schema.maxItems !== undefined && value.length > schema.maxItems)
        return `${where} must hold at most ${schema.maxItems} entries.`;
      if (schema.items)
        for (const item of value) {
          const problem = checkInput(schema.items, item, `An entry of ${where.replace(/^The /, "the ")}`);
          if (problem) return problem;
        }
      return null;
    }
    default:
      return null;
  }
}

function enumProblem(schema: JsonSchema, value: string, where: string): string | null {
  if (!schema.enum || schema.enum.includes(value)) return null;
  return `${where} must be one of ${schema.enum.map((e) => `"${String(e)}"`).join(", ")}.`;
}
