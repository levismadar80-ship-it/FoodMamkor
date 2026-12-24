// Review of PR 7204 (22/12): after the phone's Back returned a question, a tap
// on an answer was ignored (the step was still marked as answered).
import { it, expect, vi, afterEach } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderHe } from "./helpers/render-with-he";
import { QUESTIONS } from "@/lib/presence-check";
import PresenceCheck from "@/components/join/PresenceCheck";

vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

const question = () => screen.getByTestId("presence-question").getAttribute("data-question");

it("the phone's Back to a question, then an answer: the check moves on", async () => {
  window.history.replaceState(null, "", "/he/join/check");
  renderHe(<PresenceCheck />);
  fireEvent.click(screen.getByTestId("presence-start"));
  fireEvent.click(screen.getByTestId("presence-answer-dairy"));
  expect(question()).toBe("maps");
  window.history.back();
  await waitFor(() => expect(question()).toBe("type"));
  fireEvent.click(screen.getByTestId("presence-answer-dairy"));
  expect(question()).toBe("maps");
});

it("the phone's Back after «restart» shows the result that was there", async () => {
  window.history.replaceState(null, "", "/he/join/check");
  renderHe(<PresenceCheck />);
  fireEvent.click(screen.getByTestId("presence-start"));
  while (screen.queryByTestId("presence-question")) {
    fireEvent.click(screen.getByTestId(`presence-answer-${QUESTIONS.find((q) => q.id === question()).answers[0].id}`));
  }
  const restart = screen.getByTestId("presence-restart");
  const before = document.body.textContent;
  fireEvent.click(restart);
  expect(question()).toBe("type");
  window.history.back();
  expect(await screen.findByTestId("presence-restart")).toBeInTheDocument();
  expect(document.body.textContent).toBe(before);
});
