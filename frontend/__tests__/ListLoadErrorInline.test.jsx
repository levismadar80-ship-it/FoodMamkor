// @vitest-environment jsdom
/**
 * docs/DESIGN.md «A load error offers «נסו שוב»»: inside a form, «נסו שוב»
 * belongs to the message. As an outlined button under it, it stood right above
 * «שליחת בקשה לשינוי שם» and the two read as an uneven pair (Sapir 25/12).
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import ListLoadError from "@/components/ui/ListLoadError";

const show = (props) => render(
  <NextIntlClientProvider locale="he" messages={he}>
    <ListLoadError message="לא נטען" testId="x" {...props} />
  </NextIntlClientProvider>,
);

describe("ListLoadError inline", () => {
  it("keeps the message and «נסו שוב» in one box, and the retry has no shape of its own", () => {
    show({ inline: true, onRetry: vi.fn() });
    const box = screen.getByRole("alert");
    expect(box.textContent).toContain("לא נטען");
    expect(box.className).toMatch(/\bborder\b/);
    const retry = within(box).getByRole("button", { name: he.error.retry });
    expect(retry.className).toMatch(/\bborder-transparent\b/);
    expect(retry.className).toMatch(/\bunderline\b/);
  });

  it("without onRetry it is a message only", () => {
    show({ inline: true });
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("in place of a whole list the outlined button stays", () => {
    show({ onRetry: vi.fn() });
    expect(screen.getByRole("button", { name: he.error.retry }).className).toMatch(/(^|\s)border(-|\s|$)/);
  });
});
