/**
 * Typed text is never lost when a window or a form closes before it is sent
 * (lib/use-kept-draft.js; Apple HIG «Modality», docs/DESIGN.md «Typed text is
 * never lost»). Each form: closed and opened again → the text is there; sent,
 * or «ביטול» → it opens empty; another item → its own text.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const { api, push } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  push: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ default: api }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/human-check", () => ({ humanCheck: vi.fn(async () => []), robotRefusal: () => null }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }), useOptionalAuth: () => ({ user: null }) }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push }),
  Link: ({ href, children, ...rest }) => <a href={String(href)} {...rest} onClick={(e) => { e.preventDefault(); rest.onClick?.(e); }}>{children}</a>,
}));

import EventForm from "@/components/EventForm";
import ExperienceForm from "@/components/ExperienceForm";
import RecipeForm from "@/components/RecipeForm";
import ReviewReportMenu from "@/components/ReviewReportMenu";
import CustomRequestSheet from "@/components/public/CustomRequestSheet";
import OptionGroupEditor from "@/components/dashboard/options/OptionGroupEditor";
import { CancelDialog, DeclineDialog, ProposeDialog } from "@/components/dashboard/orders/OrderDialogs";
import { runSignOutCleanups } from "@/lib/sign-out-cleanup";
import { forgetKeptDrafts, useKeptDraft } from "@/lib/use-kept-draft";
import { blankDraft, draftFrom } from "@/lib/option-groups";

/** @param {any} ui */
const show = (ui) => render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem" onError={() => {}}>{ui}</NextIntlClientProvider>);
const type = (el, value) => fireEvent.change(el, { target: { value } });
const noop = () => {};

beforeEach(() => {
  forgetKeptDrafts();
  for (const fn of Object.values(api)) fn.mockReset().mockResolvedValue({ data: [] });
});

describe("useKeptDraft", () => {
  /** @param {string} key @param {any} start */
  const open = (key, start) => renderHook(() => useKeptDraft(key, start));

  it("opens with the kept value, per key", () => {
    const first = open("a", "");
    act(() => first.result.current[1]("שלום"));
    first.unmount();
    expect(open("a", "").result.current[0]).toBe("שלום");
    expect(open("b", "").result.current[0]).toBe("");
  });

  it("counts two changes made in one event", () => {
    const { result } = open("a", { x: 0, y: 0 });
    act(() => {
      result.current[1]((old) => ({ ...old, x: 1 }));
      result.current[1]((old) => ({ ...old, y: 2 }));
    });
    expect(result.current[0]).toEqual({ x: 1, y: 2 });
  });

  it("drops a text typed over a value that changed since", () => {
    const first = open("item", { name: "ישן" });
    act(() => first.result.current[1]({ name: "עריכה" }));
    first.unmount();
    expect(open("item", { name: "עודכן בשרת" }).result.current[0]).toEqual({ name: "עודכן בשרת" });
  });

  it("forgets when asked, and everything on sign-out", () => {
    const first = open("a", "");
    act(() => first.result.current[1]("x"));
    act(() => first.result.current[2]());
    first.unmount();
    expect(open("a", "").result.current[0]).toBe("");
    const second = open("a", "");
    act(() => second.result.current[1]("y"));
    second.unmount();
    runSignOutCleanups();
    expect(open("a", "").result.current[0]).toBe("");
  });
});

/**
 * One text field in one window: open, type, close, open again.
 * @type {[string, () => any, () => HTMLElement][]}
 */
const ORDER = { id: "ord-1", items: [], fulfilment: "pickup" };
const byId = (id) => () => screen.getByTestId(id);
const WINDOWS = [
  ["custom request", () => <CustomRequestSheet producer={{ id: "p1", name: "מאפייה" }} leadDays={2} ways={["pickup"]} onClose={noop} />, byId("custom-request-text")],
  ["add-on group", () => <OptionGroupEditor groupId={null} initial={blankDraft()} products={[]} onClose={noop} onStored={noop} onSaved={noop} onDeleted={noop} />, byId("option-group-name")],
  ["order change", () => <ProposeDialog order={ORDER} slots={[]} onClose={noop} onDone={noop} />, () => screen.getByLabelText(/^הודעה|הערה|סיבה|מה/, { selector: "textarea" })],
  ["order cancel", () => <CancelDialog order={ORDER} onClose={noop} onDone={noop} />, () => screen.getByRole("textbox")],
  ["event", () => <EventForm />, () => document.getElementById("title")],
  ["workshop", () => <ExperienceForm />, () => screen.getByLabelText(new RegExp(`^${he.experiences.new.field_title}`))],
  ["recipe", () => <RecipeForm />, () => screen.getByLabelText(/^שם המתכון/)],
];

describe.each(WINDOWS)("%s", (_name, ui, field) => {
  it("keeps the text when it closes unsent", () => {
    show(ui());
    expect(field().value).toBe("");
    type(field(), "מה שכתבתי");
    cleanup();
    show(ui());
    expect(field().value).toBe("מה שכתבתי");
  });
});

describe("what drops the text", () => {
  it.each([
    ["event", () => <EventForm />, () => document.getElementById("title")],
    ["workshop", () => <ExperienceForm />, WINDOWS[5][2]],
    ["recipe", () => <RecipeForm onCancel={noop} />, WINDOWS[6][2]],
    ["add-on group", WINDOWS[1][1], WINDOWS[1][2]],
  ])("«ביטול» on the %s form", (_name, ui, field) => {
    show(ui());
    type(field(), "לא צריך");
    // The form's own is the last one; the AI box above it has a «ביטול» too.
    fireEvent.click(screen.getAllByText("ביטול").at(-1));
    cleanup();
    show(ui());
    expect(field().value).toBe("");
  });

  it("a cancel note that was sent", async () => {
    api.post.mockResolvedValue({ data: { ...ORDER, status: "cancelled" } });
    const onDone = vi.fn();
    show(<CancelDialog order={ORDER} onClose={noop} onDone={onDone} />);
    type(screen.getByRole("textbox"), "נגמר");
    fireEvent.submit(screen.getByTestId("order-cancel-dialog"));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    cleanup();
    show(<CancelDialog order={ORDER} onClose={noop} onDone={onDone} />);
    expect(screen.getByRole("textbox").value).toBe("");
  });

  it("a recipe that was saved", async () => {
    api.post.mockResolvedValue({ data: { id: "r1" } });
    const onSaved = vi.fn();
    show(<RecipeForm onSaved={onSaved} />);
    type(WINDOWS[6][2](), "עוגה");
    fireEvent.submit(WINDOWS[6][2]().closest("form"));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    cleanup();
    show(<RecipeForm onSaved={onSaved} />);
    expect(WINDOWS[6][2]().value).toBe("");
  });

  it("nothing: a send that failed keeps it", async () => {
    api.post.mockRejectedValue(new Error("down"));
    show(<CancelDialog order={ORDER} onClose={noop} onDone={noop} />);
    type(screen.getByRole("textbox"), "נגמר");
    fireEvent.submit(screen.getByTestId("order-cancel-dialog"));
    await screen.findByRole("alert");
    cleanup();
    show(<CancelDialog order={ORDER} onClose={noop} onDone={noop} />);
    expect(screen.getByRole("textbox").value).toBe("נגמר");
  });
});

describe("each item has its own text", () => {
  it("a decline reason belongs to its order", () => {
    show(<DeclineDialog order={ORDER} onClose={noop} onDone={noop} />);
    type(screen.getByRole("combobox"), "reason_other");
    type(screen.getByRole("textbox"), "חופשה");
    cleanup();
    show(<DeclineDialog order={{ ...ORDER, id: "ord-2" }} onClose={noop} onDone={noop} />);
    expect(screen.queryByRole("textbox")).toBeNull();
    cleanup();
    show(<DeclineDialog order={ORDER} onClose={noop} onDone={noop} />);
    expect(screen.getByRole("textbox").value).toBe("חופשה");
  });

  it("a review report keeps its reason and words", () => {
    const menu = <ReviewReportMenu review={{ id: "rv1", user_id: "u9" }} producerId="p" authorName="דנה" />;
    const openIt = () => {
      show(menu);
      fireEvent.click(screen.getByRole("button"));
      fireEvent.click(screen.getByText(he.reviews.report.report_link));
    };
    openIt();
    fireEvent.click(screen.getByLabelText(he.reviews.report.reason_fake));
    type(document.querySelector("textarea"), "לא היה שם");
    cleanup();
    openIt();
    expect(screen.getByLabelText(he.reviews.report.reason_fake).checked).toBe(true);
    expect(document.querySelector("textarea").value).toBe("לא היה שם");
  });

  it("a template does not open on the text of another new group", () => {
    const editor = (initial) => <OptionGroupEditor groupId={null} initial={initial} products={[]} onClose={noop} onStored={noop} onSaved={noop} onDeleted={noop} />;
    show(editor(blankDraft()));
    type(screen.getByTestId("option-group-name"), "שלי");
    cleanup();
    show(editor({ ...blankDraft(), name: "רטבים" }));
    expect(screen.getByTestId("option-group-name").value).toBe("רטבים");
  });

  it("a new group that was stored is not offered again as new", async () => {
    const stored = { id: "0b000000-0000-4000-8000-00000000000b", name: "רטבים", min_select: 0, max_select: 1, options: [{ id: "0c000000-0000-4000-8000-00000000000c", name: "טחינה", price_agorot: 0, in_stock: true, is_default: false, size_prices: {} }], max_per_option: 1, product_ids: [] };
    api.post.mockResolvedValue({ data: stored });
    api.put.mockRejectedValue(new Error("link failed"));
    const initial = { ...draftFrom({ ...stored, id: "" }), productIds: ["d1"] };
    const ui = () => <OptionGroupEditor groupId={null} initial={initial} products={[{ id: "d1", name: "סביח" }]} onClose={noop} onStored={noop} onSaved={noop} onDeleted={noop} />;
    show(ui());
    type(screen.getByTestId("option-group-name"), "רטבים שלי");
    fireEvent.submit(screen.getByTestId("option-group-editor"));
    await screen.findByRole("alert");
    cleanup();
    show(ui());
    expect(screen.getByTestId("option-group-name").value).toBe("רטבים");
  });

  it("the WhatsApp code is never kept, the phone is", async () => {
    const ui = WINDOWS[0][1];
    show(ui());
    type(screen.getByTestId("order-sheet-phone"), "0501234567");
    fireEvent.click(screen.getByTestId("order-sheet-send-code"));
    type(await screen.findByTestId("order-sheet-code"), "123456");
    cleanup();
    show(ui());
    expect(screen.getByTestId("order-sheet-phone").value).toBe("0501234567");
    fireEvent.click(screen.getByTestId("order-sheet-send-code"));
    expect((await screen.findByTestId("order-sheet-code")).value).toBe("");
  });
});
