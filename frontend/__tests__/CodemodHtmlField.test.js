/**
 * CodemodHtmlField — the `no-html-select` / `no-html-textarea` codemod
 * rewrites a raw field to its ui/ component, keeping only layout classes
 * (MEH-4467).
 */
import { describe, it, expect } from "vitest";
import { transform, splitClasses } from "../../scripts/codemods/html-field.mjs";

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

describe("html-field codemod", () => {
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

  it("keeps full width for EventForm's old .input-base", () => {
    expect(splitClasses("input-base resize-none")).toEqual({ keep: "w-full resize-none", size: "sm" });
  });

  it("picks the xs size for a compact select", () => {
    expect(splitClasses("min-h-touch md:min-h-8 border px-2 py-1 bg-surface focus-ring")).toEqual({ keep: "min-h-touch md:min-h-8", size: "xs" });
  });

  it("skips a non-literal className and reports its line", () => {
    const { out, moved, skipped } = transform(SRC.replace(/className="[^"]*"/, "className={cls}"));
    expect(moved).toBe(0);
    expect(skipped).toEqual([5]);
    expect(out).toContain("<select");
  });

  it("moves a textarea and keeps the HTML default of 2 rows", () => {
    const src = 'import React from "react";\n\nconst a = <textarea value={v} className="w-full border rounded-sm px-3 py-2 resize-y" />;\nconst b = <textarea rows={5} className="border" />;\n';
    const { out, moved } = transform(src, "textarea");
    expect(moved).toBe(2);
    expect(out).toContain('<Textarea inline size="sm" rows={2} value={v} className="w-full resize-y" />');
    expect(out).toContain('<Textarea inline size="sm" rows={5} />');
    expect(out).toContain('import Textarea from "@/components/ui/Textarea";');
    expect(out).not.toContain("ui/Select");
  });
});
