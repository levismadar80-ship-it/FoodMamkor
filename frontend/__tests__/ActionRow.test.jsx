import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { parse } from "@babel/parser";
import traverseMod from "@babel/traverse";
import ActionRow from "@/components/ui/ActionRow";

const traverse = traverseMod.default || traverseMod;
const ROOT = path.join(__dirname, "..");

/** Lines of the rows that sit under centered text and are not centered themselves. */
function offCenterRows(src) {
  const hits = [];
  const classOf = (/** @type {any} */ el) => {
    const attr = el.attributes.find((/** @type {any} */ a) => a.name?.name === "className");
    return attr?.value ? src.slice(attr.value.start, attr.value.end) : "";
  };
  traverse(parse(src, { sourceType: "module", plugins: ["jsx"] }), {
    JSXOpeningElement(p) {
      if (p.node.name.name !== "ActionRow" || /mx-auto|ms-auto/.test(classOf(p.node))) return;
      const aligned = p.parentPath.findParent((up) => up.isJSXElement() && /\btext-(?:center|start)\b/.test(classOf(up.node.openingElement)));
      if (aligned && /\btext-center\b/.test(classOf(aligned.node.openingElement))) hits.push(p.node.loc.start.line);
    },
  });
  return hits;
}

// MEH-4606 — a row of actions, all one width: stacked full width on a phone,
// side by side from `sm` with every column as wide as the widest label.
describe("ActionRow", () => {
  it("stacks on a phone and makes equal columns from sm", () => {
    render(<ActionRow data-testid="row"><button type="button">א</button><button type="button">ארוך יותר</button></ActionRow>);
    const cls = screen.getByTestId("row").className.split(" ");
    expect(cls).toEqual(expect.arrayContaining(["grid", "grid-cols-1", "sm:w-fit", "sm:grid-cols-none", "sm:grid-flow-col", "sm:auto-cols-[minmax(min-content,1fr)]", "sm:self-start", "sm:justify-self-start"]));
    expect(screen.getByTestId("row").hasAttribute("data-action-row")).toBe(true);
  });

  it("in a table cell it holds the width of its labels, so a full table cannot cut them", () => {
    render(<ActionRow data-testid="row">x</ActionRow>);
    expect(screen.getByTestId("row")).toHaveClass("md:[td>&]:min-w-max");
  });

  it("starts its own line, so a text button before it never touches it", () => {
    render(<ActionRow data-testid="row">x</ActionRow>);
    expect(screen.getByTestId("row").className).not.toContain("inline");
  });

  it("keeps the caller's extra classes", () => {
    render(<ActionRow data-testid="row" className="mt-2">x</ActionRow>);
    expect(screen.getByTestId("row").className).toContain("mt-2");
  });

  // MEH-4467: the row starts at the reading side, so under a centered title it
  // needs sm:mx-auto. Without it every link page and the 404 had their buttons
  // off to one side on a computer.
  it("is centered wherever the text around it is", () => {
    expect(offCenterRows('const X = () => <div className="text-center"><ActionRow className="mt-2">x</ActionRow></div>;')).toEqual([1]);
    expect(offCenterRows('const X = () => <div className="text-center"><ActionRow className="sm:mx-auto">x</ActionRow></div>;')).toEqual([]);
    expect(offCenterRows('const X = () => <div className="text-center"><div className="text-start"><ActionRow>x</ActionRow></div></div>;')).toEqual([]);
    const files = ["app", "components"].flatMap((dir) => fs.readdirSync(path.join(ROOT, dir), { recursive: true }).map((f) => path.join(dir, String(f))));
    const rows = files.filter((f) => /\.jsx?$/.test(f)).map((f) => [f, fs.readFileSync(path.join(ROOT, f), "utf8")]).filter(([, src]) => src.includes("<ActionRow"));
    expect(rows.length, "corpus control").toBeGreaterThan(50);
    expect(rows.flatMap(([f, src]) => offCenterRows(src).map((line) => `${f}:${line}`))).toEqual([]);
  }, 60_000);

  // Every save/cancel and confirm pair in the owner dashboard goes through the
  // shared row, so the next screen does not grow its own widths again.
  it.each([
    "components/dashboard/options/OptionGroupsPanel.jsx",
    "components/dashboard/options/OptionGroupEditor.jsx",
    "components/ProductOrganizer.jsx",
    "components/dashboard/ProductVariantsField.jsx",
    "components/dashboard/RescueScheduleStrip.jsx",
    "components/dashboard/RescueRoutineEditor.jsx",
    "components/dashboard/RescueOfferCancel.jsx",
    "components/dashboard/orders/OrderPaymentForm.jsx",
    "components/dashboard/orders/OrderDestinationForm.jsx",
    "components/dashboard/orders/OwnerNoteField.jsx",
    "components/dashboard/orders/FreeLines.jsx",
    "app/[locale]/producer/dashboard/edit/cards/VideoCard.jsx",
  ])("%s lays its action pairs out with ActionRow", (file) => {
    const src = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
    expect(src).toContain('import ActionRow from "@/components/ui/ActionRow"');
    expect(src).toMatch(/<ActionRow[\s>]/);
  });
});
