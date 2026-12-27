/**
 * MEH-3052 — every "show more / show less" expander is the shared
 * components/ui/ShowMore.jsx, so the nine sites cannot drift back into five
 * looks.
 *
 * Part 1 renders the primitive: two sizes, and aria-expanded only when the
 * caller passes `expanded` (a one-way "load more" must not claim it toggles).
 * Part 2 walks app/ + components/ and fails on a raw <button> whose children
 * call t("…show_more…" | "…show_all…" | "…show_less…" | "…load_more…" | "…show_week…"): that
 * is a hand-rolled expander. A <Link> to "all X" is navigation, not this, and
 * is out of scope.
 *
 * Blind spots (by design, MEH-3052 review): keys outside EXPANDER_KEY
 * (see_all, view_more…), hard-coded Hebrew, a key held in a variable, and
 * everything under /admin/ (row disclosures, not lists).
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import { parse } from "@babel/parser";
import traverseMod from "@babel/traverse";
import ShowMore from "@/components/ui/ShowMore";

const traverse = traverseMod.default || traverseMod;
const ROOT = path.resolve(__dirname, "..");
const EXPANDER_KEY = /(^|\.)(show_more|show_all\w*|show_less|load_more|show_week|hide_week)$/;
// Buttons that reuse an expander-shaped key for a different job. Each needs a reason.
const NOT_AN_EXPANDER = {
  // «הציגו הכל» resets the map legend's category filter; it grows no list.
  "app/[locale]/map/components/MapPane.jsx": ["map.pane.show_all"],
};

describe("ShowMore primitive (MEH-3052)", () => {
  it("ends a list with the home page's tinted pill by default, no aria-expanded when expanded is not given", () => {
    render(<ShowMore onClick={() => {}} label="הצגת עוד ביקורות" />);
    const b = screen.getByRole("button", { name: "הצגת עוד ביקורות" });
    expect(b.getAttribute("data-show-more")).toBe("compact");
    expect(b.className).toContain("rounded-full");
    expect(b.className).toContain("bg-primary/5");
    expect(b.className).toContain("w-fit");
    expect(b.hasAttribute("aria-expanded")).toBe(false);
  });

  it("inline: closed → aria-expanded=false, open → true", () => {
    const { rerender } = render(
      <ShowMore size="inline" onClick={() => {}} expanded={false} label="הצגת עוד 3 ערים" />,
    );
    const b = screen.getByRole("button", { name: "הצגת עוד 3 ערים" });
    expect(b.getAttribute("data-show-more")).toBe("inline");
    expect(b.className).toContain("min-h-touch");
    expect(b.getAttribute("aria-expanded")).toBe("false");
    rerender(<ShowMore size="inline" onClick={() => {}} expanded label="הצגת פחות" />);
    expect(screen.getByRole("button", { name: "הצגת פחות" }).getAttribute("aria-expanded")).toBe("true");
  });
});

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.(jsx|js)$/.test(e.name) && !/\.(test|spec)\./.test(e.name)) out.push(full);
  }
  return out;
}

/** Raw <button> elements whose subtree calls t()/tX() with an expander key. */
export function handRolledExpanders(src) {
  const ast = parse(src, { sourceType: "module", plugins: ["jsx"] });
  const hits = [];
  traverse(ast, {
    JSXElement(p) {
      // Raw <button> and the <Button> primitive both count (MEH-3052 review).
      if (!["button", "Button", "Pressable"].includes(p.node.openingElement.name.name)) return;
      p.traverse({
        CallExpression(c) {
          const callee = c.node.callee;
          const isT = (callee.type === "Identifier" && /^t[A-Z]?\w*$/.test(callee.name))
            || (callee.type === "MemberExpression" && callee.object.type === "Identifier"
              && /^t[A-Z]?\w*$/.test(callee.object.name));
          if (!isT) return;
          // t("k") and t(cond ? "a" : "b") alike.
          const arg = c.node.arguments[0];
          const keys = arg?.type === "StringLiteral" ? [arg.value]
            : arg?.type === "ConditionalExpression"
              ? [arg.consequent, arg.alternate].filter((n) => n.type === "StringLiteral").map((n) => n.value)
              : [];
          for (const k of keys) {
            if (EXPANDER_KEY.test(k)) hits.push(`${k}@${p.node.loc.start.line}`);
          }
        },
      });
    },
  });
  return hits;
}

describe("one look per place (Sapir 27/12)", () => {
  // On 22/12 the home page got a third size of its own, and the business page
  // kept the old one. A new look replaces `compact`; it is never added beside it.
  it("the primitive offers exactly two sizes", () => {
    const ast = parse(fs.readFileSync(path.join(ROOT, "components/ui/ShowMore.jsx"), "utf8"), {
      sourceType: "module", plugins: ["jsx"],
    });
    let sizes = [];
    traverse(ast, {
      VariableDeclarator(p) {
        if (p.node.id.name === "SIZE_CLASSES") sizes = p.node.init.properties.map((x) => x.key.name);
      },
    });
    expect(sizes.sort()).toEqual(["compact", "inline"]);
  });
});

describe("MEH-3052 guard — no hand-rolled show-more <button>", () => {
  it("self-test: flags the pre-MEH-3052 ProducerActivities shape, passes the new one", () => {
    const old = `const X = () => <button type="button" onClick={f} className="mt-4 underline">{t("group_buys.show_all")}</button>;`;
    const nu = `const X = () => <ShowMore onClick={f} label={t("group_buys.show_all_count", { count: 3 })} />;`;
    expect(handRolledExpanders(old)).toEqual(["group_buys.show_all@1"]);
    expect(handRolledExpanders(nu)).toEqual([]);
    const prim = `const X = () => <Button onClick={f}>{t(open ? "show_less" : "show_more")}</Button>;`;
    expect(handRolledExpanders(prim)).toEqual(["show_less@1", "show_more@1"]);
    // «כל השבוע» was a grey hand-rolled one until 27/12, through Pressable.
    const week = `const X = () => <Pressable onClick={f}>{open ? tWindow("hide_week") : tWindow("show_week")}</Pressable>;`;
    expect(handRolledExpanders(week)).toEqual(["hide_week@1", "show_week@1"]);
  });

  it("app/ + components/ carry no raw expander <button>", () => {
    const files = ["app", "components"].flatMap((d) => walk(path.join(ROOT, d)));
    expect(files.length, "corpus control").toBeGreaterThan(200);
    let uses = 0;
    const offenders = [];
    for (const f of files) {
      const rel = path.relative(ROOT, f).split(path.sep).join("/");
      const src = fs.readFileSync(f, "utf8");
      uses += (src.match(/<ShowMore\b/g) || []).length;
      // The mark belongs to the primitive: written by hand, it hides a look-alike.
      if (/data-show-more=/.test(src) && rel !== "components/ui/ShowMore.jsx") offenders.push(`${rel}: data-show-more by hand`);
      // admin is phone-QA'd too, but its expanders are row disclosures, not lists.
      if (rel.includes("/admin/")) continue;
      const exempt = NOT_AN_EXPANDER[rel] || [];
      for (const h of handRolledExpanders(src)) {
        if (!exempt.includes(h.split("@")[0])) offenders.push(`${rel}: ${h}`);
      }
    }
    // Offenders first: a hand-rolled expander must name itself, not trip the control.
    expect(offenders).toEqual([]);
    expect(uses, "corpus control: the primitive must be in use").toBeGreaterThanOrEqual(6);
  }, 60_000);
});
