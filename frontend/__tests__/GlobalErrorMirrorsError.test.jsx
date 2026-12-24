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

describe("global-error says the same as error.js", () => {
  for (const key of ["heading", "message", "retry", "home"]) {
    it(key, () => {
      const html = renderToStaticMarkup(<GlobalError error={new Error("x")} reset={() => {}} />);
      expect(html).toContain(he.errors.boundary[key]);
    });
  }
});
