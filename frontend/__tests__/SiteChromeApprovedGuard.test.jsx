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
// Related:  components/Footer.jsx, scripts/checks/pr-evidence-guard.sh (the
//           per-PR line), .claude/rules/frontend.md «What every page shows».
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

/** @param {Record<string, any>} node @param {string} path @returns {string[]} */
const keysOf = (node, path) =>
  Object.entries(node).flatMap(([key, value]) =>
    typeof value === "string" ? [`${path}.${key}`] : keysOf(value, `${path}.${key}`),
  );

/** Everything a visitor reads or presses in the footer, top to bottom. */
function footerItems() {
  vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
  const { container } = render(
    <NavSupplyProvider supply={{ events: true, experiences: true, groupBuys: true, rescue: true }}>
      <Footer year={2026} />
    </NavSupplyProvider>,
  );
  return [...container.querySelectorAll("a, button, input, p, h3")]
    // A heading or a paragraph that holds a link is listed by the link.
    .filter((el) => !el.querySelector("a, button"))
    .map((el) => el.getAttribute("href") ?? el.getAttribute("name") ?? el.textContent?.trim())
    .filter(Boolean);
}

afterEach(() => vi.unstubAllEnvs());

describe("what every page shows is approved item by item", () => {
  it("every word under `nav` in he.json has an approval entry, and no entry is left over", () => {
    expect(keysOf(he.nav, "nav").sort(), HOW).toEqual(Object.keys(approvals.labels).sort());
  });

  it("no approval entry is empty", () => {
    const entries = [...Object.entries(approvals.labels), ...approvals.footerOrder.map((row) => [row.item, row.approved])];
    expect(entries.filter(([, approved]) => !approved?.trim()), HOW).toEqual([]);
  });

  it("the footer shows the approved items in the approved order", () => {
    expect(footerItems(), HOW).toEqual(approvals.footerOrder.map((row) => row.item));
  });
});
