/**
 * MEH-4590 — «העסק שלכם? לניהול החנות» at the end of «אודות»: who sees it, and
 * the window's states (missing, sending, sent, refused). The words are the ones
 * Sapir approved on 31/12/2026.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const post = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ default: { post } }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => null }));
vi.mock("@/components/OwnerSectionEditLink", () => ({ default: () => null }));
vi.mock("@/components/FadeInSection", () => ({ default: ({ children }) => <section>{children}</section>, REVEAL_PRESET: {} }));

import AboutSection from "@/app/[locale]/producer/[id]/components/AboutSection";
import OwnershipRequestModal from "@/components/OwnershipRequestModal";
import { showToast } from "@/lib/toast";
import { forgetKeptDrafts } from "@/lib/use-kept-draft";

const wrap = (ui) => render(<NextIntlClientProvider locale="he" messages={he}>{ui}</NextIntlClientProvider>);
const about = (extra) => wrap(<AboutSection producer={{ id: "b1", name: "חוות", description: "דבש מהגליל.", ...extra }} />);
const openWindow = (onClose = vi.fn()) => {
  wrap(<OwnershipRequestModal producerId="b1" onClose={onClose} />);
  return onClose;
};
const fill = (name = "תמר כהן", email = "tamar@example.com") => {
  fireEvent.change(screen.getByLabelText(/^שם/), { target: { value: name } });
  fireEvent.change(screen.getByLabelText(/^מייל/), { target: { value: email } });
};
const send = () => fireEvent.click(screen.getByRole("button", { name: "שליחת הבקשה" }));

beforeEach(() => {
  vi.clearAllMocks();
  forgetKeptDrafts();
});

describe("the line at the end of «אודות»", () => {
  it("is there only when the server says the page can be asked for", () => {
    about({ can_request_ownership: true });
    expect(screen.getByTestId("shop-ownership-line")).toHaveTextContent("העסק שלכם? לניהול החנות");
  });

  it.each([[false], [undefined]])("is not drawn for %s", (can_request_ownership) => {
    about({ can_request_ownership });
    expect(screen.queryByText("לניהול החנות")).toBeNull();
  });

  it("opens the window", async () => {
    about({ can_request_ownership: true });
    fireEvent.click(screen.getByRole("button", { name: "לניהול החנות" }));
    expect(await screen.findByRole("dialog", { name: "לניהול החנות" })).toHaveTextContent(
      "כדי לוודא שהעסק שלכם, ניצור קשר בטלפון או במייל של העסק ששמורים אצלנו.",
    );
  });
});

describe("the window", () => {
  it("says what is missing and sends nothing", () => {
    openWindow();
    send();
    expect(screen.getByText(he.forms.missing.person_name)).toBeVisible();
    expect(screen.getByText(he.forms.missing.email)).toBeVisible();
    expect(post).not.toHaveBeenCalled();
  });

  it.each(["א", "דנה 050", "www.x.co"])("refuses «%s» as a name, as the server does", (name) => {
    openWindow();
    fill(name);
    send();
    expect(screen.getByText(he.forms.missing.person_name)).toBeVisible();
    expect(post).not.toHaveBeenCalled();
  });

  it("sends, says so in the approved words, and closes", async () => {
    let answer;
    post.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const onClose = openWindow();
    fill();
    send();
    expect(await screen.findByRole("button", { name: "בשליחה…" })).toBeDisabled();
    await waitFor(() => expect(post).toHaveBeenCalledWith("/producers/b1/ownership-request", { name: "תמר כהן", email: "tamar@example.com" }));
    answer({ data: { sent: true } });
    const done = await screen.findByTestId("ownership-request-sent");
    expect(done).toHaveTextContent("קיבלנו את הבקשה.");
    expect(done).toHaveTextContent("נחזור אליכם לפי הטלפון או המייל של העסק ששמורים אצלנו.");
    expect(screen.queryByRole("button", { name: "שליחת הבקשה" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "סגרו" }));
    expect(onClose).toHaveBeenCalled();
  });

  it.each([
    ["the server sent nothing", () => post.mockResolvedValue({ data: { sent: false } })],
    ["the network fails", () => post.mockRejectedValue(new Error("network"))],
  ])("never claims a request went out when %s, and keeps what was typed", async (_why, arrange) => {
    arrange();
    openWindow();
    fill();
    send();
    await waitFor(() => expect(showToast.error).toHaveBeenCalledWith(he.auth.register.producer.identity_check.request_failed));
    expect(screen.queryByTestId("ownership-request-sent")).toBeNull();
    expect(screen.getByLabelText(/^שם/)).toHaveValue("תמר כהן");
  });
});
