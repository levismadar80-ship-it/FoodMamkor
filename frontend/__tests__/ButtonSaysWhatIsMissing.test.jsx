/**
 * Refs MEH-4467 — a form's button is pressable when something is missing, and
 * the press says what (Sapir 23/12). Three states: before a press (quiet),
 * after a press with a gap (line + focus, nothing sent), filled (it sends, and
 * the emptied form is quiet again).
 */
import { useState } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { useMissingFields } from "@/lib/use-missing-fields";
import EmailChangeForm from "@/components/EmailChangeForm";
import ForgotPasswordClient from "@/app/[locale]/forgot-password/ForgotPasswordClient";
import ReportInfoModal from "@/components/ReportInfoModal";
import CategoryRequestModal from "@/components/CategoryRequestModal";
import PageFillPanel from "@/components/PageFillPanel";

const api = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: api }));
const updateProfile = vi.fn();
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ updateProfile, user: null }), useOptionalAuth: () => null }));

const M = he.forms.missing;
const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>{ui}</NextIntlClientProvider>,
  );
const press = (name) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  for (const fn of [...Object.values(api), updateProfile]) fn.mockReset();
  api.post.mockResolvedValue({ data: {} });
});

describe("useMissingFields", () => {
  function Form({ onSend }) {
    const [a, setA] = useState("");
    const [b, setB] = useState("");
    const missing = useMissingFields([
      { id: "a", problem: !a && "need a" },
      { id: "b", problem: !b && "need b" },
    ]);
    const send = () => {
      if (missing.stop()) return;
      onSend(a, b);
      setA("");
      setB("");
    };
    return (
      <>
        <input id="a" data-testid="a" value={a} onChange={(e) => setA(e.target.value)} />
        <p>{missing.of("a")}</p>
        <input id="b" data-testid="b" value={b} onChange={(e) => setB(e.target.value)} />
        <p>{missing.of("b")}</p>
        <button onClick={send}>send</button>
      </>
    );
  }

  it("is quiet until the press, then names every gap and focuses the first", () => {
    const onSend = vi.fn();
    render(<Form onSend={onSend} />);
    expect(screen.queryByText(/need/)).toBeNull();
    press("send");
    expect(screen.getByText("need a")).toBeTruthy();
    expect(screen.getByText("need b")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByTestId("a"));
    expect(onSend).not.toHaveBeenCalled();
  });

  it("drops a line as its field is filled, sends, and the emptied form is quiet", () => {
    const onSend = vi.fn();
    render(<Form onSend={onSend} />);
    press("send");
    fireEvent.change(screen.getByTestId("a"), { target: { value: "1" } });
    expect(screen.queryByText("need a")).toBeNull();
    expect(screen.getByText("need b")).toBeTruthy();
    press("send");
    expect(document.activeElement).toBe(screen.getByTestId("b"));
    fireEvent.change(screen.getByTestId("b"), { target: { value: "2" } });
    press("send");
    expect(onSend).toHaveBeenCalledWith("1", "2");
    expect(screen.queryByText(/need/)).toBeNull();
  });
});

describe("the forms", () => {
  it("email change: names both fields, then the bad address", () => {
    window.history.replaceState(null, "", "/settings#email-change");
    wrap(<EmailChangeForm />);
    press(he.settings.profile.email_change.save);
    expect(screen.getByText(M.email)).toBeTruthy();
    expect(screen.getByText(M.password)).toBeTruthy();
    fireEvent.change(document.getElementById("email-change-new"), { target: { value: "dana" } });
    expect(screen.getByText(M.email_invalid)).toBeTruthy();
    expect(updateProfile).not.toHaveBeenCalled();
    window.history.replaceState(null, "", "/");
  });

  it("forgot password: says to write the email and sends nothing", async () => {
    wrap(<ForgotPasswordClient />);
    fireEvent.click(screen.getByTestId("forgot-submit"));
    expect(screen.getByText(M.email)).toBeTruthy();
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("forgot-email"), { target: { value: "dana@example.com" } });
    fireEvent.click(screen.getByTestId("forgot-submit"));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
  });

  it("report a detail: an empty report and a broken reply address are both named", () => {
    wrap(<ReportInfoModal open onClose={() => {}} producerSlug="x" />);
    fireEvent.change(document.getElementById("report-info-email"), { target: { value: "dana" } });
    press(he.modals.report_info.submit);
    expect(screen.getByText(M.report)).toBeTruthy();
    expect(screen.getByText(M.email_invalid)).toBeTruthy();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("a dialog closed after a refused send reopens quiet", () => {
    const ui = (open) => (
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <CategoryRequestModal open={open} onClose={() => {}} />
      </NextIntlClientProvider>
    );
    const { rerender } = render(ui(true));
    press(he.modals.category_request.submit);
    expect(screen.getByText(M.category)).toBeTruthy();
    rerender(ui(false));
    rerender(ui(true));
    expect(screen.queryByText(M.category)).toBeNull();
  });

  it("the line is already the field's description when the focus arrives", () => {
    wrap(<CategoryRequestModal open onClose={() => {}} />);
    const field = document.getElementById("cat-req-name");
    field.blur();
    let described = "";
    field.addEventListener("focus", () => {
      described = document.getElementById(field.getAttribute("aria-describedby") ?? "")?.textContent ?? "";
    });
    press(he.modals.category_request.submit);
    expect(described).toContain(M.category);
  });

  it("a missing category: two letters are not enough, and it says how many", () => {
    wrap(<CategoryRequestModal open onClose={() => {}} />);
    fireEvent.change(document.getElementById("cat-req-name"), { target: { value: "אב" } });
    press(he.modals.category_request.submit);
    expect(screen.getByText(M.category)).toBeTruthy();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("fill the page from a text: a short text gets a reason, not a grey button", () => {
    wrap(<PageFillPanel profile={{}} readUrl="/x" saveUrl="/y" onSaved={() => {}} />);
    fireEvent.click(screen.getByTestId("page-fill-open"));
    fireEvent.click(screen.getByTestId("page-fill-read"));
    expect(screen.getByText(M.text.replace("{min}", "20"))).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByTestId("page-fill-text"));
    expect(api.post).not.toHaveBeenCalled();
  });
});
