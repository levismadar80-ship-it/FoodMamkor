// MEH-4407 (Sapir 23/12): an unfinished check is offered again on the same
// device, and the next result is compared with the last score kept there.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderHe } from "./helpers/render-with-he";
import { trackEvent } from "@/lib/analytics";
import PresenceCheck from "@/components/join/PresenceCheck";
import { PROGRESS_KEY, SCORE_KEY, parseProgress, saveScore } from "@/lib/presence-saved";

vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));

const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/he/join/check");
});
afterEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

const tap = (id) => fireEvent.click(screen.getByTestId(id));
const question = () => screen.getByTestId("presence-question");
const answers = () => within(question()).getAllByRole("button").filter((b) => b.dataset.testid?.startsWith("presence-answer-"));
/** Answer all that is left with the first option, except `override`. */
const finish = (override = {}) => {
  while (screen.queryByTestId("presence-question")) {
    const pick = override[question().dataset.question];
    if (pick) tap(`presence-answer-${pick}`);
    else fireEvent.click(answers()[0]);
  }
};

// eslint-disable-next-line no-restricted-syntax -- the test reads what the check wrote
const savedGaps = () => JSON.parse(localStorage.getItem(SCORE_KEY)).gaps;

it("first visit: nothing to continue, and no earlier score on the result", () => {
  renderHe(<PresenceCheck />);
  expect(screen.queryByTestId("presence-resume")).toBeNull();
  tap("presence-start");
  finish();
  expect(screen.queryByTestId("presence-previous")).toBeNull();
});

it("a check left in the middle continues at the same question with its answers and picks", () => {
  const { unmount } = renderHe(<PresenceCheck />);
  tap("presence-place-social");
  tap("presence-start");
  tap("presence-answer-dairy");
  tap("presence-answer-unsure");
  expect(question().dataset.question).toBe("details");
  unmount();
  window.history.replaceState(null, "", "/he/join/check");

  renderHe(<PresenceCheck />);
  tap("presence-resume-go");
  expect(question().dataset.question).toBe("details");
  tap("presence-back");
  expect(question().dataset.question).toBe("maps"); // the website is known from the opening question
  expect(screen.getByTestId("presence-answer-unsure")).toHaveAttribute("aria-pressed", "true");
});

it("«start over» forgets the unfinished check", () => {
  const { unmount } = renderHe(<PresenceCheck />);
  tap("presence-start");
  tap("presence-answer-dairy");
  unmount();
  window.history.replaceState(null, "", "/he/join/check");
  renderHe(<PresenceCheck />);
  tap("presence-resume-forget");
  expect(screen.queryByTestId("presence-resume")).toBeNull();
  expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
});

it("a finished check keeps its score and what was missing, never the answers, and the next one is compared with it", () => {
  saveScore(45);
  renderHe(<PresenceCheck />);
  tap("presence-start");
  finish({ ordering: "whatsapp" });
  expect(screen.getByTestId("presence-previous")).toHaveTextContent("45");
  expect(screen.getByTestId("presence-previous")).toHaveTextContent("92");
  expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
  expect(Object.keys(JSON.parse(localStorage.getItem(SCORE_KEY))).sort()).toEqual(["at", "gaps", "score"]);
});

it("changing an answer from the result is the same check, not «last time»", async () => {
  renderHe(<PresenceCheck />);
  tap("presence-start");
  finish();
  window.history.back();
  await waitFor(() => expect(question().dataset.question).toBe("mentions"));
  tap("presence-answer-none");
  expect(screen.getByTestId("presence-score-value")).toHaveTextContent("96");
  expect(screen.queryByTestId("presence-previous")).toBeNull();
});

it("Back past «restart» to the last question asks what is open instead of failing", async () => {
  renderHe(<PresenceCheck />);
  tap("presence-start");
  finish();
  tap("presence-restart");
  window.history.back();
  await screen.findByTestId("presence-result");
  window.history.back();
  await waitFor(() => expect(question().dataset.question).toBe("mentions"));
  tap("presence-answer-none");
  expect(question().dataset.question).toBe("type");
});

it("an unfinished check is offered for 14 days, and a broken value is ignored", () => {
  const now = Date.UTC(2026, 11, 23);
  const raw = (at, v = 4) => JSON.stringify({ v, at, step: 2, answers: { type: "dairy", maps: "gone" }, start: null });
  expect(parseProgress(raw(now - 13 * DAY), now)).toEqual({ step: 2, answers: { type: "dairy" }, start: null });
  expect(parseProgress(raw(now - 15 * DAY), now)).toBeNull();
  // Before 23/12 «with reviews» did not say how many: such a check is not continued.
  expect(parseProgress(raw(now - DAY, 1), now)).toBeNull();
  expect(parseProgress("{", now)).toBeNull();
});

it("a continued check does not count its start or its earlier questions again", () => {
  const { unmount } = renderHe(<PresenceCheck />);
  tap("presence-place-none");
  tap("presence-start");
  tap("presence-answer-dairy");
  unmount();
  window.history.replaceState(null, "", "/he/join/check");
  renderHe(<PresenceCheck />);
  trackEvent.mockClear();
  tap("presence-resume-go");
  expect(question().dataset.question).toBe("maps");
  tap("presence-answer-no");
  expect(trackEvent.mock.calls).toEqual([["presence_check_question", { question: "ordering" }]]);
});

it("a finished check keeps what was missing, and the result says where it will show", () => {
  renderHe(<PresenceCheck />);
  tap("presence-start");
  finish({ ordering: "phone", hours: "no" });
  expect(savedGaps()).toEqual(["ordering", "hours"]);
  expect(screen.getByTestId("presence-kept")).toBeInTheDocument();
});

it("only gaps no dashboard row shows: the result promises nothing", () => {
  renderHe(<PresenceCheck />);
  tap("presence-start");
  finish({ mentions: "none" });
  expect(savedGaps()).toEqual(["mentions"]);
  expect(screen.queryByTestId("presence-kept")).toBeNull();
});
