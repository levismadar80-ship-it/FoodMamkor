/**
 * Module:   contract-row
 * Purpose:  One row of a list as the server describes it (backend/openapi.json):
 *           every field with a neutral value, for a list the seed leaves empty.
 *           The page parses it with the schema generated from the same file, so
 *           a row that is wrong shows as a list that failed, never as a pass.
 * Does NOT: choose values a check cares about; the caller overrides those.
 * REUSES:   __tests__/helpers/contract-row.js does the same for vitest, from
 *           the generated zod schemas (ES modules Playwright does not load).
 */
import fs from "node:fs";
import path from "node:path";

type Schema = {
  $ref?: string; type?: string; format?: string; enum?: unknown[]; const?: unknown;
  anyOf?: Schema[]; allOf?: Schema[]; items?: Schema; properties?: Record<string, Schema>; default?: unknown;
};

const FILE = path.join(__dirname, "..", "..", "backend", "openapi.json");
const contract = JSON.parse(fs.readFileSync(FILE, "utf8")) as {
  paths: Record<string, Partial<Record<"get" | "post", { responses: Record<string, { content?: Record<string, { schema: Schema }> }> }>>>;
  components: { schemas: Record<string, Schema> };
};

const resolve = (schema: Schema): Schema => (schema.$ref ? resolve(contract.components.schemas[schema.$ref.split("/").pop()!]) : schema);

const TEXT: Record<string, () => string> = {
  uuid: () => "00000000-0000-4000-8000-0000000000ff",
  "date-time": () => new Date().toISOString(),
  date: () => new Date().toISOString().slice(0, 10),
  time: () => "10:00:00",
  email: () => "row@example.com",
};
const BY_TYPE: Record<string, (s: Schema) => unknown> = {
  string: (s) => TEXT[s.format ?? ""]?.() ?? "טקסט",
  integer: () => 1,
  number: () => 1,
  boolean: () => false,
  array: () => [],
  object: (s) => Object.fromEntries(Object.entries(s.properties ?? {}).map(([key, field]) => [key, value(field)])),
};

function value(raw: Schema): unknown {
  const schema = resolve(raw);
  if (schema.default !== undefined) return schema.default;
  if (schema.const !== undefined) return schema.const;
  if (schema.enum) return schema.enum[0];
  const options = schema.anyOf ?? schema.allOf;
  if (options) return options.some((o) => o.type === "null") ? null : value(options[0]);
  return BY_TYPE[schema.type ?? ""]?.(schema) ?? null;
}

/** A row of `GET feed`, where «*» stands for an id; `key` names the list inside an object answer. */
export function contractRow(feed: string, key?: string): Record<string, unknown> {
  // An address of its own comes before one with an id in it.
  const fits = (p: string) => new RegExp(`^${p.replace(/\{[a-z_]+\}/g, "[^/]+")}$`).test(feed);
  const path = feed in contract.paths ? feed : (Object.keys(contract.paths).find(fits) ?? feed);
  const read = contract.paths[path]?.get ?? contract.paths[path]?.post;
  const answer = resolve(read?.responses["200"]?.content?.["application/json"]?.schema ?? {});
  const items = key ? resolve(answer.properties?.[key] ?? {}).items : answer.items;
  if (!items) throw new Error(`GET ${feed}${key ? ` {${key}}` : ""} is not a list in backend/openapi.json`);
  return value(items) as Record<string, unknown>;
}
