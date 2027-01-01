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
const push = vi.hoisted(() => vi.fn());
vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("next/link")).default,
  useRouter: () => ({ push }),
}));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => null }));
vi.mock("@/components/OwnerSectionEditLink", () => ({ default: () => null }));
vi.mock("@/components/FadeInSection", () => ({ default: ({ children }) => <section>{children}</section>, REVEAL_PRESET: {} }));

import AboutSection from "@/app/[locale]/producer/[id]/components/AboutSection";
import OwnershipRequestModal from "@/components/OwnershipRequestModal";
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
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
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
    expect(await screen.findByRole("alert")).toHaveTextContent("הבקשה לא נשלחה. אפשר לנסות שוב מאוחר יותר, או לכתוב לנו.");
    expect(screen.getByRole("link", { name: "לכתוב לנו" })).toHaveAttribute("href", expect.stringMatching(/\/contact$/));
    expect(screen.queryByTestId("ownership-request-sent")).toBeNull();
    expect(screen.getByLabelText(/^שם/)).toHaveValue("תמר כהן");
  });
});

describe("when the server can check by itself", () => {
  const reachCode = async () => {
    post.mockResolvedValueOnce({ data: { sent: true, next: "code" } });
    openWindow();
    fill();
    send();
    await screen.findByText("שלחנו קוד בוואטסאפ לטלפון של העסק ששמור אצלנו.");
  };
  const typeCode = (code) => {
    fireEvent.change(screen.getByLabelText(/^קוד אימות/), { target: { value: code } });
    fireEvent.click(screen.getByRole("button", { name: "המשך לפתיחת חשבון" }));
  };

  it("takes the code to the page that opens the account", async () => {
    await reachCode();
    expect(screen.getByLabelText(/^קוד אימות/)).toHaveFocus();
    post.mockResolvedValueOnce({ data: { token: "tok-1" } });
    typeCode("246 810");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/owner-invite/tok-1"));
    expect(post).toHaveBeenLastCalledWith("/producers/b1/ownership-request/code", { name: "תמר כהן", code: "246810" });
  });

  it.each([
    [422, "הקוד לא נכון או שפג תוקפו. אפשר לנסות שוב."],
    [500, "לא הצלחנו לבדוק את הקוד. אפשר לנסות שוב בעוד רגע."],
  ])("a %s keeps the window and says why", async (status, words) => {
    await reachCode();
    post.mockRejectedValueOnce({ response: { status } });
    typeCode("000000");
    expect(await screen.findByRole("alert")).toHaveTextContent(words);
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "המשך לפתיחת חשבון" })).toBeEnabled();
  });

  it("too many tries: says so, and not «try again later»", async () => {
    post.mockRejectedValue({ response: { status: 429, data: { detail: "יותר מדי ניסיונות. נסו שוב בעוד שעה." } } });
    openWindow();
    fill();
    send();
    expect(await screen.findByRole("alert")).toHaveTextContent("יותר מדי ניסיונות. נסו שוב בעוד שעה.");
  });

  it("a short code is not sent", async () => {
    await reachCode();
    typeCode("12");
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("says that a link went to the saved email", async () => {
    post.mockResolvedValue({ data: { sent: true, next: "link" } });
    openWindow();
    fill();
    send();
    expect(await screen.findByTestId("ownership-request-sent")).toHaveTextContent("שלחנו קישור.");
    expect(screen.queryByLabelText(/^קוד אימות/)).toBeNull();
  });
});
