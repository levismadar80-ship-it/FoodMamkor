/**
 * Module:   PresenceResultOrder.test
 * Purpose:  The presence result answers in the order an owner asks (MEH-4407,
 *           Sapir 23/12): why this score, what to fix first, one place to act.
 * Does NOT: check the score (presence-check.test.js) or the real page
 *           (e2e/flows/67-presence-check.spec.ts).
 * Related:  components/join/PresenceResult.jsx · components/join/PresenceActions.jsx
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { QUESTIONS, scorePresence } from "../lib/presence-check";

vi.mock("next-intl", async (original) => await original());
// eslint-disable-next-line design-system/no-html-anchor -- the stand-in for ui/Link itself
vi.mock("@/i18n/navigation", () => ({ getPathname: () => "/", Link: ({ href, children, ...rest }) => <a href={typeof href === "string" ? href : href.pathname} {...rest}>{children}</a> }));
const { default: PresenceResult } = await import("../components/join/PresenceResult");

const best = Object.fromEntries(QUESTIONS.map((q) => [q.id, q.answers.reduce((a, b) => ((b.points ?? 0) > (a.points ?? 0) ? b : a)).id]));
const worst = (n) => {
  const answers = { ...best };
  for (const q of QUESTIONS) {
    if (scorePresence(answers).gaps.length === n) break;
    answers[q.id] = q.answers.reduce((a, b) => ((b.points ?? 0) < (a.points ?? 0) ? b : a)).id;
  }
  expect(scorePresence(answers).gaps).toHaveLength(n);
  return answers;
};
const show = (answers) => render(<NextIntlClientProvider locale="he" messages={he}><PresenceResult answers={answers} onRestart={() => {}} /></NextIntlClientProvider>);

describe("the order of the presence result", () => {
  it("explains the score, then what to fix, then one place to act", () => {
    show(worst(4));
    const ids = ["presence-score", "presence-categories", "presence-strengths", "presence-gap", "presence-cta-band", "presence-share"];
    const nodes = ids.map((id) => screen.getAllByTestId(id)[0]);
    nodes.slice(1).forEach((n, i) => expect(nodes[i].compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING, `${ids[i]} before ${ids[i + 1]}`).toBeTruthy());
    expect(screen.getAllByText(he.presence_check.result.cta)).toHaveLength(1);
    expect(within(screen.getByTestId("presence-cta-band")).getByTestId("presence-help-request")).toBeInTheDocument();
  });

  it.each([[1, 1], [3, 3], [4, 4]])("%i gaps: all shown, no button", (n, shown) => {
    show(worst(n));
    expect(screen.getAllByTestId("presence-gap")).toHaveLength(shown);
    expect(screen.queryByTestId("presence-gaps-more")).toBeNull();
  });

  it("many gaps: the three that cost most, the rest open and close", () => {
    const answers = worst(6);
    show(answers);
    const fills = () => screen.getAllByTestId("presence-gap").map((n) => n.dataset.fill);
    const all = scorePresence(answers).gaps.map((g) => g.fill);
    expect(fills()).toEqual(all.slice(0, 3));
    const more = screen.getByTestId("presence-gaps-more");
    expect(more).toHaveTextContent("הצגת עוד 3 דברים לשיפור");
    fireEvent.click(more);
    expect(fills()).toEqual(all);
    more.scrollIntoView = vi.fn();
    fireEvent.click(more);
    expect(fills()).toHaveLength(3);
    // the folded cards were above the button: it is brought back into view
    expect(more.scrollIntoView).toHaveBeenCalledOnce();
  });
});
