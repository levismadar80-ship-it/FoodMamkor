/**
 * Module:   NotLiveNote.test
 * Purpose:  Each business status that keeps events and recipes off the site has
 *           its own true sentence, in both languages, and an approved one none.
 * Related:  components/dashboard/NotLiveNote.jsx.
 * History:  MEH-4467 (creation).
 */
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider, useTranslations } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import he from "../messages/he.json";
import NotLiveNote from "@/components/dashboard/NotLiveNote";

const auth = vi.hoisted(() => ({ user: null }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth }));
vi.mock("@/i18n/navigation", async () => ({ Link: (await import("next/link")).default }));

function Page({ namespace }) {
  return <NotLiveNote t={useTranslations(namespace)} testId="note" />;
}

const draw = (status, namespace, messages = he) => {
  auth.user = status === null ? null : { producer_status: status };
  render(
    <NextIntlClientProvider locale={messages === he ? "he" : "en"} messages={messages}>
      <Page namespace={namespace} />
    </NextIntlClientProvider>,
  );
};
const plain = (text) => text.replace(/<\/?contact>/g, "");

describe.each([
  ["events", "dashboard.producer.manage_events", (m) => m.dashboard.producer.manage_events],
  ["recipes", "recipes.dashboard", (m) => m.recipes.dashboard],
])("the note above %s", (_name, namespace, texts) => {
  it.each([
    ["draft", "pending_note"],
    ["pending", "pending_note"],
    ["rejected", "rejected_note"],
    ["inactive", "inactive_note"],
  ])("a %s business reads its own sentence", (status, key) => {
    for (const messages of [he, en]) {
      draw(status, namespace, messages);
      expect(screen.getAllByTestId("note").at(-1).textContent).toBe(plain(texts(messages)[key]));
    }
  });

  it.each([["approved"], ["something new"], [null]])("%s: no note", (status) => {
    draw(status, namespace);
    expect(screen.queryByTestId("note")).toBeNull();
  });
});

it("a paused business can write to us from the note", () => {
  draw("inactive", "recipes.dashboard");
  expect(screen.getByRole("link").getAttribute("href")).toBe("/contact?topic=business");
});
