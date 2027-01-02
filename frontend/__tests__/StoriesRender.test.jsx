import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/he.json";

// A story nobody opens for a month must still open: a renamed part or prop breaks here, on the PR that renames it.
const files = import.meta.glob("../stories/*.stories.jsx", { eager: true });
const sources = Object.values(import.meta.glob("../stories/*.stories.jsx", { eager: true, query: "?raw", import: "default" })).join("\n");
const parts = Object.entries(import.meta.glob("../components/ui/*.jsx", { eager: true, query: "?raw", import: "default" })).map(([file, code]) => {
  const name = file.split("/").pop().replace(".jsx", "");
  return { name, draws: [name, ...[...code.matchAll(/^export (?:default )?function ([A-Z]\w+)/gm)].map((found) => found[1])], hooks: [...code.matchAll(/^export function (use[A-Z]\w+)/gm)].map((found) => found[1]) };
});
const stories = Object.entries(files).flatMap(([file, { default: about, ...all }]) =>
  Object.entries(all).map(([name, story]) => [`${file.split("/").pop()} ${name}`, about, story]),
);

/** Nothing to see: each of these puts no letter and no box on the page. */
const DRAWS_NOTHING = {
  SlowLoadingWatch: "a hidden mark that counts how long a loader stands",
  UiNames: "a function that marks the names of buttons inside a text; the text is the caller's",
  NewWindowHint: "hidden words that links which open a window point at, once a page",
  "autofill-scope": "tells the fields inside it not to offer saved details",
};

describe("every Storybook story draws its parts", () => {
  it("finds the stories", () => expect(stories.length).toBeGreaterThanOrEqual(30));

  // A new shared part arrives with its story, or the stories fall behind the site.
  it("every shared part has a story", () => {
    const without = parts.filter(({ draws, hooks }) => !draws.some((part) => new RegExp(`<${part}[\\s/>]`).test(sources)) && !hooks.some((hook) => sources.includes(`${hook}()`))).map(({ name }) => name);
    expect(without.sort()).toEqual(Object.keys(DRAWS_NOTHING).sort());
  });

  it.each(stories)("%s", (_, about, story) => {
    const complaints = vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = render(<NextIntlClientProvider locale="he" messages={messages} timeZone="Asia/Jerusalem">{story.render()}</NextIntlClientProvider>);
    expect(about.title).toBeTruthy();
    const drawn = [...container.querySelectorAll("[data-state] > div, [data-ground]"), ...screen.queryAllByRole("dialog")];
    expect(drawn.length).toBeGreaterThan(0);
    for (const box of drawn) expect(box).not.toBeEmptyDOMElement();
    for (const dialog of screen.queryAllByRole("dialog")) expect(dialog).toHaveAccessibleName();
    expect(complaints.mock.calls).toEqual([]);
    complaints.mockRestore();
  });
});
