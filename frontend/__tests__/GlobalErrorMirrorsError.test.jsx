/**
 * MEH-4467 — global-error.js replaces the root layout, so its Hebrew is typed
 * in the file. It must say what error.js says (errors.boundary in he.json).
 * The «write to us» line is not there: HebrewLiteralRatchet lets the file hold
 * four literals and no more.
 */
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import he from "../messages/he.json";

vi.mock("@/lib/sentry-capture", () => ({ captureException: vi.fn() }));

import GlobalError from "@/app/global-error";

const { heading, message, retry, home } = he.errors.boundary;

describe("global-error says the same as error.js", () => {
  it.each([heading, message, retry, home])("«%s»", (text) => {
    const view = renderToStaticMarkup(<GlobalError error={new Error("x")} reset={() => {}} />);
    expect(view).toContain(text);
  });

  it("names the tab, as the layout it replaces no longer does", () => {
    const view = renderToStaticMarkup(<GlobalError error={new Error("x")} reset={() => {}} />);
    expect(view).toContain(`<title>${heading} | מהמקור</title>`);
  });
});
