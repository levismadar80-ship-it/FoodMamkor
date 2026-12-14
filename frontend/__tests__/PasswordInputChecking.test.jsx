// MEH-4467: PasswordInput derives «checking» from the last value whose check
// answered. A strong-enough value retyped after going below the length floor
// is checked again (spinner), never shown as «not breached» from a stale answer.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act } from "@testing-library/react";

const post = vi.fn();
vi.mock("@/lib/api", () => ({ default: { post: (...a) => post(...a) } }));

import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import PasswordInput from "@/components/PasswordInput";

const CHECKING = he.forms.password.checking;
const field = (value) => (
  <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
    <PasswordInput value={value} onChange={() => {}} />
  </NextIntlClientProvider>
);

const LONG = "password1234";
const listText = () => screen.getByRole("list").textContent;

describe("PasswordInput breach check state", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    post.mockReset();
    post.mockResolvedValue({ data: { failures: ["too_common"] } });
  });
  afterEach(() => vi.useRealTimers());

  it("a value retyped after going short shows checking until its new answer", async () => {
    const view = render(field(LONG));
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(post).toHaveBeenCalledTimes(1);
    const answered = listText();
    expect(answered).not.toContain(CHECKING);

    view.rerender(field("pass"));
    view.rerender(field(LONG));
    expect(listText()).toContain(CHECKING);

    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(post).toHaveBeenCalledTimes(2);
    expect(listText()).toBe(answered);
  });
});
