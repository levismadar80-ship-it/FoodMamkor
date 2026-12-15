/**
 * CodemodButton — scripts/codemods/button.mjs (MEH-4467): which raw <button>
 * becomes a look-less ui/Pressable and which stays for ui/Button by hand.
 * Cases are copied from real sites this codemod met (admin/group-buys filter,
 * admin/kashrut preview, admin/users confirm).
 */
import { describe, it, expect } from "vitest";
import { transform, isPill } from "../../scripts/codemods/button.mjs";

const wrap = (button) => `export default function F({ on, s }) {\n  return (\n    ${button}\n  );\n}\n`;

describe("button codemod", () => {
  it("a neutral chip that turns green only on hover is not a pill", () => {
    expect(isPill("bg-surface border border-border text-text px-4 py-2 rounded-full hover:border-primary hover:text-primary")).toBe(false);
    expect(isPill("px-4 py-2 rounded-full bg-primary text-white")).toBe(true);
  });

  it("--chips moves a filter chip whose fill lives only in its on-branch", () => {
    const src = wrap('<button onClick={() => s("")} className={`px-4 rounded-full border ${on ? "bg-primary text-white border-primary" : "bg-surface text-fg-muted border-border"}`}>x</button>');
    expect(transform(src).out).toContain("<button");
    const { out, stats } = transform(src, { chips: true });
    expect(stats.chip).toBe(1);
    expect(out).toContain("<Pressable");
    expect(out).toContain('import Pressable from "@/components/ui/Pressable";');
  });

  it("--chips moves a toggle with aria-pressed even when its class is a pill", () => {
    const { stats } = transform(wrap('<button aria-pressed={on} onClick={s} className="bg-primary text-white rounded-full">x</button>'), { chips: true });
    expect(stats.chip).toBe(1);
  });

  it("an action whose colour follows its outcome (static text-white) stays for ui/Button", () => {
    const src = wrap('<button onClick={s} className={`px-4 py-2 rounded-full text-white ${on ? "bg-primary" : "bg-danger-600"}`}>x</button>');
    const { out, stats } = transform(src, { chips: true });
    expect(stats.chip).toBe(0);
    expect(stats.pill).toBe(1);
    expect(out).toBe(src);
  });

  it("an action filled in both branches (text-white in each) is not a chip", () => {
    const src = wrap('<button onClick={s} className={`px-4 py-2 rounded-full ${on ? "bg-primary text-white" : "bg-danger-600 text-white"}`}>x</button>');
    const { stats } = transform(src, { chips: true });
    expect(stats.chip).toBe(0);
  });
});
