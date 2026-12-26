// @ts-check
// Module:   SiteChromeApprovedGuard.test
// Purpose:  What every page shows (the footer, and every word under `nav` in
//           he.json) changes only with Sapir's yes written beside it in
//           site-chrome-approvals.json, one entry per item.
// Why:      26/12/2026: «רישיונות קוד פתוח» reached the live footer in merge
//           train #7945. The PR body's one `Copy approved:` line covered the
//           other parts and never named this link, and the one test that lists
//           the footer links was edited in the same commit. The social links
//           moved beside the logo the same week and only a new test knew it.
//           An entry per item stays with the item inside a train.
// Does NOT: prove that the approval is true. It makes the question impossible
//           to skip; the rule-5a reviewer reads the entry against the thread.
//           Nor see a move made in CSS alone, what only a signed-in visitor or
//           a new subscriber sees, or strings outside `nav`.
// Related:  components/Footer.jsx, scripts/checks/pr-evidence-guard.sh (the
//           per-PR line).
// History:  MEH-4467 (creation).
import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";

vi.mock("next-intl", () => ({ useTranslations: () => (key) => key, useLocale: () => "he" }));
vi.mock("next/image", () => ({ default: (props) => <img {...props} alt={props.alt ?? ""} /> }));
vi.mock("@/components/LanguageToggle", () => ({ default: () => <button type="button">language</button> }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ prefetch: () => {} }),
  Link: ({ href, children, prefetch: _prefetch, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), get: vi.fn(() => new Promise(() => {})) } }));

import Footer from "@/components/Footer";
import { NavSupplyProvider } from "@/lib/nav-supply-context";
import he from "../messages/he.json";
import approvals from "./site-chrome-approvals.json";

const HOW =
  "Shown on every page, so it needs Sapir's yes first (what it says and where it sits). " +
  "Then write it in __tests__/site-chrome-approvals.json with her date and words.";

/** @param {Record<string, any>} node @param {string} path @returns {[string, string][]} */
const stringsOf = (node, path) =>
  Object.entries(node).flatMap(([key, value]) =>
    typeof value === "string" ? [[`${path}.${key}`, value]] : stringsOf(value, `${path}.${key}`),
  );

/** @param {Element} el the words that sit directly in the element */
const ownText = (el) =>
  [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim();

/** Everything a visitor reads or presses in the footer, top to bottom: a link
 * as «label -> address», the rest by its words. */
function footerItems() {
  vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
  const { container } = render(
    <NavSupplyProvider supply={{ events: true, experiences: true, groupBuys: true, rescue: true }}>
      <Footer year={2026} />
    </NavSupplyProvider>,
  );
  return [...container.querySelectorAll("*")]
    .filter((el) => !el.parentElement?.closest("a, button"))
    .map((el) => {
      if (!el.matches("a, button, input")) return ownText(el);
      const label = el.getAttribute("aria-label") ?? el.getAttribute("placeholder") ?? el.textContent?.trim();
      return el.matches("a") ? `${label} -> ${el.getAttribute("href")}` : label;
    })
    .filter(Boolean);
}

/** What was already there on 26/12/2026 with no yes from Sapir on record. */
const NO_YES = "no yes from Sapir found";
const NO_YES_ON_26_12 = 13;

afterEach(() => vi.unstubAllEnvs());

describe("what every page shows is approved item by item", () => {
  it("every string under `nav` in he.json is in the approvals file with these words", () => {
    const approved = Object.fromEntries(Object.entries(approvals.strings).map(([key, row]) => [key, row.text]));
    expect(Object.fromEntries(stringsOf(he.nav, "nav")), HOW).toEqual(approved);
  });

  it("the footer shows the approved items in the approved order", () => {
    expect(footerItems(), HOW).toEqual(approvals.footerOrder.map((row) => row.item));
  });

  it("every entry says who approved it, and the ones without a yes only get fewer", () => {
    const entries = [...Object.values(approvals.strings), ...approvals.footerOrder];
    expect(entries.filter((row) => !row.approved?.trim()), HOW).toEqual([]);
    expect(entries.filter((row) => row.approved.startsWith(NO_YES)).length, HOW).toBeLessThanOrEqual(NO_YES_ON_26_12);
  });
});
