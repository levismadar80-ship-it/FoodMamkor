/**
 * MEH-4159 chunk B — the owner's certificate card: organic certificate, olive
 * oil lab test, Olive Board approval. The card alone, under the real he.json.
 * Cells: 0 / 1 / many requests; pending, live, expired, rejected, revoked.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { israelToday } from "@/lib/israel-date";
import { formatDate } from "@/lib/format-date";
import { CertBadgesCard, KashrutCard } from "@/app/[locale]/producer/dashboard/edit/cards";

vi.mock("@/i18n/navigation", () => ({ Link: "a" }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));

const C = he.dashboard.producer.certificates;
const K = he.dashboard.producer.kashrut;
const LABEL = he.badges.cert_organic.label;
const LAB = he.badges.cert_olive_oil_lab.label;
const PHOTO = "https://res.cloudinary.com/demo/image/upload/v1/cert.jpg";
const DAY = 86400000;
const NOW = Date.parse("2026-12-20T10:00:00Z");
const day = (n) => israelToday(new Date(NOW + n * DAY));
const row = (over) => ({
  id: "r1", badge_code: "organic-certified", status: "pending", notes: null, cert_url: PHOTO,
  expires_on: null, created_at: "2026-12-01T10:00:00", ...over,
});

const mount = (ui) =>
  render(<NextIntlClientProvider locale="he" messages={he}>{ui}</NextIntlClientProvider>);
const card = (rows = [], props = {}) => {
  api.get.mockResolvedValue({ data: rows });
  return mount(<CertBadgesCard {...props} />);
};
const list = () => screen.findByTestId("certificates-requests");
const items = async () => within(await list()).getAllByRole("listitem").map((li) => li.textContent);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.clearAllMocks();
  api.post.mockResolvedValue({ data: {} });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("CertBadgesCard", () => {
  it("0 requests: the intro and the form with the three certificates only", async () => {
    card();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith("/producers/me/kashrut-requests"));
    expect(screen.getByText(C.intro)).toBeInTheDocument();
    expect(screen.queryByTestId("certificates-requests")).toBeNull();
    const options = within(screen.getByRole("combobox", { name: C.select_label })).getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([
      C.select_placeholder, LABEL, LAB, he.badges.cert_olive_oil_board.label,
    ]);
  });

  it("kashrut requests are not listed here", async () => {
    card([row(), row({ id: "r2", badge_code: "rabanut" })]);
    expect(await items()).toEqual([LABEL + K.status_pending]);
  });

  it("a live certificate says until when, through its last day", async () => {
    card([row({ status: "approved", expires_on: day(0) })]);
    expect(await items()).toEqual([LABEL + C.status_live.replace("{date}", formatDate(day(0), "he"))]);
  });

  it("an expired certificate says so and invites a new one", async () => {
    card([row({ status: "approved", expires_on: day(-1) })]);
    expect(await items()).toEqual([LABEL + C.status_expired.replace("{date}", formatDate(day(-1), "he"))]);
  });

  it("rejected and revoked show the reason; the admin's note on a live one does not", async () => {
    card([
      row({ status: "rejected", notes: "הצילום מטושטש" }),
      row({ id: "r2", badge_code: "olive-oil-lab", status: "revoked", notes: "התעודה בוטלה" }),
      row({ id: "r3", badge_code: "olive-oil-board", status: "approved", expires_on: day(30), notes: "צורף על ידי אדמין" }),
    ]);
    const texts = await items();
    expect(texts[0]).toContain("הצילום מטושטש");
    expect(texts[1]).toContain(K.status_revoked);
    expect(texts[1]).toContain("התעודה בוטלה");
    expect(texts[2]).not.toContain("אדמין");
  });

  it("many: a waiting renewal is shown beside the live badge; older history is not", async () => {
    card([
      row({ id: "new", created_at: "2026-12-20T10:00:00" }),
      row({ id: "live", status: "approved", expires_on: day(10), created_at: "2026-02-01T10:00:00" }),
      row({ id: "old", status: "rejected", created_at: "2026-01-01T10:00:00" }),
    ]);
    const texts = await items();
    expect(texts).toHaveLength(2);
    expect(texts[0]).toContain(K.status_pending);
    expect(texts[1]).toContain(formatDate(day(10), "he"));
  });

  it("a waiting request stays listed under a newer approval: the server refuses a second one", async () => {
    card([
      row({ id: "granted", status: "approved", expires_on: day(10), created_at: "2026-12-10T10:00:00" }),
      row({ id: "waiting" }),
    ]);
    expect(await items()).toEqual([expect.stringContaining(formatDate(day(10), "he")), LABEL + K.status_pending]);
  });

  it("two live approvals of one badge: the date is the later one, as on the page", async () => {
    card([
      row({ id: "newer", status: "approved", expires_on: day(5), created_at: "2026-12-10T10:00:00" }),
      row({ id: "older", status: "approved", expires_on: day(50) }),
    ]);
    expect(await items()).toEqual([LABEL + C.status_live.replace("{date}", formatDate(day(50), "he"))]);
  });

  it("both olive-oil badges live: the board row says the page shows the lab test only", async () => {
    const both = (labEnds) => [
      row({ id: "lab", badge_code: "olive-oil-lab", status: "approved", expires_on: day(labEnds) }),
      row({ id: "board", badge_code: "olive-oil-board", status: "approved", expires_on: day(20) }),
    ];
    const { unmount } = card(both(20));
    const [lab, board] = await items();
    expect(lab).not.toContain(C.board_covered);
    expect(board).toContain(C.board_covered);
    unmount();
    // control: once the lab test expired, the board badge is the one shown
    card(both(-1));
    expect((await items())[1]).not.toContain(C.board_covered);
  });

  it("cannot be sent while a replacement photo is still uploading", async () => {
    card();
    const send = screen.getByRole("button", { name: K.submit_cta });
    const pickPhoto = () =>
      fireEvent.change(screen.getByTestId("certificates-cert-input"), {
        target: { files: [new File(["x"], "c.jpg", { type: "image/jpeg" })] },
      });
    fireEvent.change(screen.getByRole("combobox", { name: C.select_label }), { target: { value: "organic-certified" } });
    api.post.mockResolvedValueOnce({ data: { url: PHOTO } });
    pickPhoto();
    await waitFor(() => expect(send).toBeEnabled());
    let finish;
    api.post.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    pickPhoto();
    await waitFor(() => expect(send).toBeDisabled());
    finish({ data: { url: PHOTO } });
    await waitFor(() => expect(send).toBeEnabled());
  });

  it("sends only with a photo, then says where the answer will appear", async () => {
    const reportDirty = vi.fn();
    card([], { reportDirty });
    const send = screen.getByRole("button", { name: K.submit_cta });
    fireEvent.change(screen.getByRole("combobox", { name: C.select_label }), { target: { value: "olive-oil-lab" } });
    expect(screen.getByText(C.photo_hint)).toBeInTheDocument();
    fireEvent.click(send); // no photo: it says so, once, and goes to the picker
    expect(screen.getByRole("alert")).toHaveTextContent(C.photo_hint);
    expect(screen.getAllByText(C.photo_hint)).toHaveLength(1);
    expect(screen.getByTestId("certificates-cert-input")).toHaveFocus();
    expect(api.post).not.toHaveBeenCalled();
    expect(reportDirty).toHaveBeenLastCalledWith("certificates", true);

    api.post.mockResolvedValueOnce({ data: { url: PHOTO } });
    fireEvent.change(screen.getByTestId("certificates-cert-input"), {
      target: { files: [new File(["x"], "c.jpg", { type: "image/jpeg" })] },
    });
    await waitFor(() => expect(send).toBeEnabled());
    expect(screen.queryByText(C.photo_hint)).toBeNull();
    fireEvent.click(send);
    expect(await screen.findByRole("status")).toHaveTextContent(C.success);
    expect(api.post).toHaveBeenLastCalledWith("/producers/me/kashrut-request", {
      badge_code: "olive-oil-lab", cert_url: PHOTO,
    });
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
  });

  it("both fields the form stops at are marked, and the photo label has no brackets (MEH-4467)", async () => {
    card();
    const photo = screen.getByTestId("certificates-cert-input");
    expect(screen.getByRole("combobox", { name: C.select_label })).toBeRequired();
    expect(photo).toBeRequired();
    const note = screen.getByTestId("required-note");
    expect(screen.getAllByText("*").filter((star) => !note.contains(star))).toHaveLength(2);
    // Brackets around Latin and Hebrew together read backwards.
    expect(K.upload_label).not.toMatch(/[()/]/);
  });

  it("the server's Hebrew refusal is shown and the form stays filled", async () => {
    card();
    api.post.mockResolvedValueOnce({ data: { url: PHOTO } });
    fireEvent.change(screen.getByRole("combobox", { name: C.select_label }), { target: { value: "organic-certified" } });
    fireEvent.change(screen.getByTestId("certificates-cert-input"), {
      target: { files: [new File(["x"], "c.jpg", { type: "image/jpeg" })] },
    });
    const send = screen.getByRole("button", { name: K.submit_cta });
    await waitFor(() => expect(send).toBeEnabled());
    api.post.mockRejectedValueOnce({ response: { data: { detail: { code: "badge_request_pending", message: "בקשה לתג הזה כבר ממתינה לאישור" } } } });
    fireEvent.click(send);
    expect(await screen.findByRole("alert")).toHaveTextContent("בקשה לתג הזה כבר ממתינה לאישור");
    expect(screen.getByRole("combobox", { name: C.select_label })).toHaveValue("organic-certified");
  });
});

describe("KashrutCard beside certificates", () => {
  it("a waiting organic request neither shows there nor hides «בלי תעודת כשרות»", async () => {
    api.get.mockResolvedValue({ data: [row()] });
    mount(<KashrutCard profile={{ kashrut_badges: [] }} />);
    expect(await screen.findByRole("switch")).toBeInTheDocument();
    expect(screen.queryByTestId("kashrut-requests")).toBeNull();
    expect(screen.getByText(K.empty)).toBeInTheDocument();
  });
});
