// MEH-3623: the shared shells that replaced copies in the legal pages and the
// business guides. Behaviour only: render / call, then read what came out.
import { describe, it, expect } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import LegalPage from "@/components/legal/LegalPage";
import { buildGuideBlocks } from "@/lib/guide-blocks";

describe("buildGuideBlocks", () => {
  const t = (k) => `T(${k})`;

  it("passes a rule through, translates text, and expands a counted list", () => {
    const out = buildGuideBlocks(
      [
        { type: "p", key: "intro" },
        { type: "hr" },
        { type: "ul", key: "tips", count: 2 },
      ],
      t,
    );
    expect(out).toEqual([
      // The key stays on the block: a guide's dashboard link is placed after
      // it (lib/guide-dashboard-links.js).
      { type: "p", key: "intro", text: "T(body.intro)" },
      { type: "hr" },
      { type: "ul", key: "tips", items: ["T(body.tips.i0)", "T(body.tips.i1)"] },
    ]);
  });

  it("returns an empty list for an empty outline", () => {
    expect(buildGuideBlocks([], t)).toEqual([]);
  });
});

describe("LegalPage", () => {
  const sections = [
    { id: "a", title: "כותרת א", body: "גוף א" },
    { id: "b", title: "כותרת ב", body: "גוף ב" },
  ];

  // Contents cells: few sections (none) / many (closed, then open).
  it("long documents get a closed contents list that links every section", () => {
    const many = ["a", "b", "c", "d", "e"].map((id) => ({ id, title: `T ${id}`, body: id }));
    const { rerender } = render(
      <LegalPage testId="legal-z" heading="h" dateLines={["d"]} sections={many.slice(0, 4)} contentsLabel="תוכן" />,
    );
    expect(screen.queryByTestId("legal-contents")).toBeNull();
    expect(screen.queryByTestId("legal-contents-side")).toBeNull();
    rerender(<LegalPage testId="legal-z" heading="h" dateLines={["d"]} sections={many} contentsLabel="תוכן" />);
    const box = screen.getByTestId("legal-contents");
    expect(box.open).toBe(false);
    fireEvent.click(within(box).getByText("תוכן"));
    expect(box.open).toBe(true);
    expect(within(box).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["#a", "#b", "#c", "#d", "#e"]);
    // From lg the same list stands beside the text; one of the two is shown.
    const side = screen.getByTestId("legal-contents-side");
    expect(within(side).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["#a", "#b", "#c", "#d", "#e"]);
    expect(side.className.split(/\s+/)).toEqual(expect.arrayContaining(["hidden", "lg:block"]));
    expect(box.className.split(/\s+/)).toContain("lg:hidden");
  });

  it("renders the heading, every date line and one h2 per section", () => {
    render(
      <LegalPage testId="legal-x" heading="מדיניות" dateLines={["שורה 1", "שורה 2"]} sections={sections} />,
    );
    expect(screen.getByTestId("legal-x")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("מדיניות");
    expect(screen.getByText("שורה 1")).toBeTruthy();
    expect(screen.getByText("שורה 2")).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "כותרת א",
      "כותרת ב",
    ]);
    expect(screen.getByText("גוף ב")).toBeTruthy();
  });

  it("renders no section card when there are no sections", () => {
    render(<LegalPage testId="legal-y" heading="ריק" dateLines={["d"]} sections={[]} />);
    expect(screen.queryAllByRole("heading", { level: 2 })).toHaveLength(0);
  });
});
