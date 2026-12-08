/**
 * CodemodHtmlSelect — the `no-html-select` codemod rewrites a raw <select>
 * to ui/Select and keeps only the layout classes (MEH-4483).
 */
import { describe, it, expect } from "vitest";
import { transform, splitClasses } from "../../scripts/codemods/html-select.mjs";

const SRC = `import React from "react";

export default function F() {
  return (
    <select
      value={v}
      onChange={(e) => set(e.target.value)}
      className="w-full border border-border rounded-sm px-3 py-2 bg-surface focus-ring"
    >
      <option value="a">a</option>
    </select>
  );
}
`;

describe("html-select codemod", () => {
  it("moves the element, keeps layout classes and adds one import", () => {
    const { out, moved } = transform(SRC);
    expect(moved).toBe(1);
    expect(out).toContain('<Select inline size="sm"');
    expect(out).toContain('className="w-full"');
    expect(out).toContain("</Select>");
    expect(out).not.toContain("<select");
    expect(out.match(/import Select from "@\/components\/ui\/Select";/g)).toHaveLength(1);
    // the import goes right after the last import, not after a blank line
    expect(out.startsWith('import React from "react";\nimport Select')).toBe(true);
  });

  it("drops className entirely when nothing but look classes were there", () => {
    const { out } = transform(SRC.replace("w-full ", ""));
    expect(out).not.toMatch(/className=/);
    expect(out).toMatch(/size="sm"\n\s+value=\{v\}/);
  });

  it("picks the xs size for a compact select", () => {
    expect(splitClasses("min-h-touch md:min-h-8 border px-2 py-1 bg-surface focus-ring")).toEqual({ keep: "", size: "xs" });
  });

  it("skips a non-literal className and reports its line", () => {
    const { out, moved, skipped } = transform(SRC.replace(/className="[^"]*"/, "className={cls}"));
    expect(moved).toBe(0);
    expect(skipped).toEqual([5]);
    expect(out).toContain("<select");
  });
});
