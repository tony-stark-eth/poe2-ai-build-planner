import { expect } from "vitest";
import type { JsonSchema } from "./schema";

/** The rules every tool's schema must keep: an object whose required fields are listed in its properties. */
export function expectValidSchema(schema: JsonSchema): void {
  expect(schema.type).toBe("object");
  const properties = schema.properties ?? {};
  for (const name of schema.required ?? []) expect(Object.keys(properties)).toContain(name);
  expect(schema.additionalProperties).toBe(false);
  for (const rule of Object.values(properties)) {
    for (const t of [rule.type].flat())
      expect(["string", "integer", "number", "array", "boolean", "object", "null"]).toContain(t);
    expect(rule.description ?? "").not.toBe("");
    if (rule.type === "array") expect(rule.items?.type).toBeDefined();
  }
}
