/**
 * MEH-1167 — KashrutCard isolation tests.
 *
 * Renders the CARD directly (not ProducerDashboardEditPage — the full-page
 * mount hangs the vitest runner) under the REAL NextIntlClientProvider +
 * he.json, mirroring the EditTabLicenseCard.test.jsx harness.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { KashrutCard } from "@/app/[locale]/producer/dashboard/edit/cards";

// cards.jsx imports @/i18n/navigation (view-on-page link); mock so
// createNavigation's next/navigation import never loads in jsdom.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
}));

const K = he.dashboard.producer.kashrut;
const C = he.dashboard.producer.certificates;
const BADGES = he.kashrut.badges;
const PHOTO = "https://res.cloudinary.com/demo/image/upload/v1/cert.jpg";

// MEH-4467: a request needs a photo of the certificate. Call after render.
async function addPhoto() {
  api.post.mockResolvedValueOnce({ data: { url: PHOTO } });
  fireEvent.change(screen.getByTestId("kashrut-cert-input"), {
    target: { files: [new File(["x"], "c.jpg", { type: "image/jpeg" })] },
  });
  await screen.findByText(K.upload_replace_cta);
}

function renderCard(profile = {}, props = {}) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <KashrutCard
        profile={{ kashrut_badges: [], ...profile }}
        {...props}
      />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: [] });
  api.post.mockResolvedValue({ data: {} });
});

describe("Edit-tab KashrutCard (isolation)", () => {
  it("fetches own requests on mount and shows the empty state", async () => {
    renderCard();
    await waitFor(() =>
      expect(api.get).toHaveBeenCalledWith("/producers/me/kashrut-requests"),
    );
    expect(screen.getByText(K.empty)).toBeInTheDocument();
  });

  it("renders an approved badge via KashrutBadgeStrip (zone 1)", async () => {
    renderCard({ kashrut_badges: ["rabanut"], kashrut_verified_at: "2026-01-01T00:00:00" });
    expect(await screen.findByText(K.approved_heading)).toBeInTheDocument();
    // The label renders in BOTH the approved strip and a select option, so
    // ≥2 occurrences prove the strip added its pill on top of the option.
    expect(screen.getAllByText(BADGES.rabanut.label).length).toBeGreaterThanOrEqual(2);
  });

  it("renders a pending request with its status chip (zone 2)", async () => {
    api.get.mockResolvedValue({
      data: [{ id: "r1", badge_code: "badatz", status: "pending", notes: null }],
    });
    renderCard();
    // Scope to the requests list — the badge label also appears in the select.
    const list = await screen.findByTestId("kashrut-requests");
    // Waiting looks like waiting, not like the green of an approved badge.
    expect(within(list).getByText(K.status_pending)).toHaveClass("text-warning-800");
    expect(within(list).getByText(BADGES.badatz.label)).toBeInTheDocument();
  });

  it("shows a rejected request's admin notes", async () => {
    api.get.mockResolvedValue({
      data: [
        { id: "r2", badge_code: "chalak", status: "rejected", notes: "התעודה לא ברורה" },
      ],
    });
    renderCard();
    const list = await screen.findByTestId("kashrut-requests");
    expect(within(list).getByText(K.status_rejected)).toBeInTheDocument();
    expect(within(list).getByText("התעודה לא ברורה")).toBeInTheDocument();
  });

  // MEH-2518: revoke. Cells: revoked alone → shown with reason; revoked with a
  // newer request for the same badge → hidden (it is history).
  it("shows a revoked badge as «התג הוסר» with the admin's reason", async () => {
    api.get.mockResolvedValue({
      data: [
        { id: "v1", badge_code: "rabanut", status: "revoked", notes: "התעודה בוטלה", created_at: "2026-09-01T10:00:00" },
      ],
    });
    renderCard();
    const list = await screen.findByTestId("kashrut-requests");
    expect(within(list).getByText(K.status_revoked)).toBeInTheDocument();
    expect(within(list).getByText("התעודה בוטלה")).toBeInTheDocument();
  });

  it("hides a revoked row once a newer request for the same badge exists", async () => {
    api.get.mockResolvedValue({
      data: [
        { id: "v1", badge_code: "rabanut", status: "revoked", notes: "התעודה בוטלה", created_at: "2026-09-01T10:00:00" },
        { id: "p2", badge_code: "rabanut", status: "pending", notes: null, created_at: "2026-10-01T10:00:00" },
      ],
    });
    renderCard();
    const list = await screen.findByTestId("kashrut-requests");
    expect(within(list).getByText(K.status_pending)).toBeInTheDocument();
    expect(within(list).queryByText(K.status_revoked)).toBeNull();
    expect(within(list).queryByText("התעודה בוטלה")).toBeNull();
  });

  // MEH-4476: «בלי תעודת כשרות» shows only when there is no certificate and
  // no request waiting, and only after the requests have loaded.
  describe("the «בלי תעודת כשרות» switch", () => {
    const sw = () => screen.queryByTestId("kashrut-none-row");

    it("is not shown before the requests load", () => {
      api.get.mockReturnValue(new Promise(() => {}));
      renderCard();
      expect(sw()).toBeNull();
    });

    it("is shown with no certificate and no request", async () => {
      renderCard();
      await waitFor(() => expect(sw()).not.toBeNull());
    });

    it("is not shown with an approved badge", async () => {
      renderCard({ kashrut_badges: ["rabanut"] });
      await screen.findByText(K.approved_heading);
      await waitFor(() => expect(api.get).toHaveBeenCalled());
      expect(sw()).toBeNull();
    });

    it("is not shown while a request waits", async () => {
      api.get.mockResolvedValue({
        data: [{ id: "r1", badge_code: "badatz", status: "pending", notes: null }],
      });
      renderCard();
      await screen.findByTestId("kashrut-requests");
      expect(sw()).toBeNull();
    });

    it("a sent request turns the page's copy of the statement off", async () => {
      const onSave = vi.fn();
      renderCard({ no_kashrut_certificate: true }, { onSave });
      await waitFor(() => expect(api.get).toHaveBeenCalled());
      fireEvent.change(screen.getByTestId("kashrut-badge-select"), { target: { value: "mehadrin" } });
      await addPhoto();
      fireEvent.click(screen.getByRole("button", { name: K.submit_cta }));
      await waitFor(() => expect(onSave).toHaveBeenCalledWith({ no_kashrut_certificate: false }));
    });
  });

  it("submits a request via POST /producers/me/kashrut-request and shows success", async () => {
    renderCard();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    fireEvent.change(screen.getByTestId("kashrut-badge-select"), {
      target: { value: "mehadrin" },
    });
    // MEH-4467: no photo, no request (it could never be approved).
    fireEvent.click(screen.getByRole("button", { name: K.submit_cta }));
    expect(screen.getByRole("alert")).toHaveTextContent(C.photo_hint);
    expect(api.post).not.toHaveBeenCalled();
    await addPhoto();
    fireEvent.click(screen.getByRole("button", { name: K.submit_cta }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith("/producers/me/kashrut-request", {
        badge_code: "mehadrin",
        cert_url: PHOTO,
      }),
    );
    expect(await screen.findByText(K.success)).toBeInTheDocument();
  });

  it("surfaces the backend 409 Hebrew detail inline, not a vanishing toast", async () => {
    const detail = "בקשה לתג הזה כבר ממתינה לאישור";
    renderCard();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    fireEvent.change(screen.getByTestId("kashrut-badge-select"), {
      target: { value: "rabanut" },
    });
    await addPhoto();
    api.post.mockRejectedValueOnce({ response: { data: { detail } } });
    fireEvent.click(screen.getByRole("button", { name: K.submit_cta }));
    expect(await screen.findByText(detail)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("submit with no badge type says to choose one, focuses the select, sends nothing", async () => {
    renderCard();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    const select = screen.getByTestId("kashrut-badge-select");
    fireEvent.click(screen.getByRole("button", { name: K.submit_cta }));
    expect(screen.getByRole("alert")).toHaveTextContent(K.select_placeholder);
    expect(select).toHaveFocus();
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.change(select, { target: { value: "shmitta" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  // MEH-1439: free-text kosher that isn't verified earns no public "כשר" filter
  // appearance (MEH-986). The hint explains why + points at the cert upload.
  describe("filter hint (MEH-1439)", () => {
    it("shows the hint when free-text kosher is set AND not verified", async () => {
      renderCard({ kosher: "חלבי", kashrut_verified_at: null });
      const hint = await screen.findByTestId("kashrut-filter-hint");
      expect(hint).toHaveTextContent(K.filter_hint);
    });

    it("hides the hint once kashrut is verified", async () => {
      renderCard({ kosher: "חלבי", kashrut_verified_at: "2026-01-01T00:00:00Z" });
      await waitFor(() => expect(api.get).toHaveBeenCalled());
      expect(screen.queryByTestId("kashrut-filter-hint")).not.toBeInTheDocument();
    });

    it("hides the hint when there is no free-text kosher", async () => {
      renderCard({ kosher: "", kashrut_verified_at: null });
      await waitFor(() => expect(api.get).toHaveBeenCalled());
      expect(screen.queryByTestId("kashrut-filter-hint")).not.toBeInTheDocument();
    });
  });

  // MEH-2405: an approved badge with no certificate behind it renders as plain
  // text on the public page (MEH-1672 makes it tappable only when a cert is
  // servable). The owner had no way to know. One quiet row per such badge.
  describe("missing-certificate nudge (MEH-2405)", () => {
    const rows = () => screen.queryAllByTestId("kashrut-missing-cert");
    const settle = () =>
      waitFor(() => expect(api.get).toHaveBeenCalledWith("/producers/me/kashrut-requests"));

    it("no approved badge → no row", async () => {
      renderCard({ kashrut_badges: [] });
      await settle();
      expect(rows()).toHaveLength(0);
    });

    it("approved badge, no request at all → one row naming the badge", async () => {
      renderCard({ kashrut_badges: ["badatz"] });
      await waitFor(() => expect(rows()).toHaveLength(1));
      expect(rows()[0].textContent).toContain(BADGES.badatz.label);
    });

    it("approved badge + approved request carrying a cert → no row", async () => {
      api.get.mockResolvedValue({
        data: [{ id: "a", badge_code: "badatz", status: "approved", cert_url: "https://x/c.jpg" }],
      });
      renderCard({ kashrut_badges: ["badatz"] });
      await settle();
      await waitFor(() => expect(rows()).toHaveLength(0));
    });

    it("approved badge + pending request carrying a cert → no row (the pending chip already says it)", async () => {
      api.get.mockResolvedValue({
        data: [{ id: "p", badge_code: "badatz", status: "pending", cert_url: "https://x/c.jpg" }],
      });
      renderCard({ kashrut_badges: ["badatz"] });
      await screen.findByTestId("kashrut-requests");
      expect(rows()).toHaveLength(0);
    });

    it("approved badge + approved request WITHOUT a cert → row", async () => {
      api.get.mockResolvedValue({
        data: [{ id: "a", badge_code: "badatz", status: "approved", cert_url: null }],
      });
      renderCard({ kashrut_badges: ["badatz"] });
      await waitFor(() => expect(rows()).toHaveLength(1));
    });

    it("rejected request with a cert does not count as covered", async () => {
      api.get.mockResolvedValue({
        data: [{ id: "r", badge_code: "badatz", status: "rejected", cert_url: "https://x/c.jpg" }],
      });
      renderCard({ kashrut_badges: ["badatz"] });
      await waitFor(() => expect(rows()).toHaveLength(1));
    });

    it("two uncovered badges → two rows; a covered third adds none", async () => {
      api.get.mockResolvedValue({
        data: [{ id: "a", badge_code: "rabanut", status: "approved", cert_url: "https://x/c.jpg" }],
      });
      renderCard({ kashrut_badges: ["badatz", "chalak", "rabanut"] });
      await waitFor(() => expect(rows()).toHaveLength(2));
      const text = rows().map((r) => r.textContent).join("|");
      expect(text).toContain(BADGES.badatz.label);
      expect(text).toContain(BADGES.chalak.label);
      expect(text).not.toContain(BADGES.rabanut.label);
    });

    it("the row goes away once a request with a photo is sent (list reloads after submit)", async () => {
      api.get
        .mockResolvedValueOnce({ data: [] })
        .mockResolvedValue({
          data: [{ id: "p", badge_code: "rabanut", status: "pending", cert_url: "https://x/c.jpg" }],
        });
      renderCard({ kashrut_badges: ["rabanut"] });
      await waitFor(() => expect(rows()).toHaveLength(1));
      fireEvent.change(screen.getByTestId("kashrut-badge-select"), { target: { value: "rabanut" } });
      await addPhoto();
      fireEvent.click(screen.getByRole("button", { name: K.submit_cta }));
      await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(rows()).toHaveLength(0));
    });

    it("request list failed to load → no row (unknown is not 'missing')", async () => {
      api.get.mockRejectedValue(new Error("network"));
      renderCard({ kashrut_badges: ["badatz"] });
      await settle();
      // Give the rejected promise a tick to land before asserting absence.
      await new Promise((r) => setTimeout(r, 0));
      expect(rows()).toHaveLength(0);
    });
  });
});

// MEH-2572: past its date the badge is off the page, but stays in the list.
describe("KashrutCard after the certificate lapsed", () => {
  const LAPSED = { kashrut_badges: ["rabanut"], kashrut_verified_at: "2025-12-01T10:00:00Z", has_current_kashrut: false };
  const APPROVED = { id: "a1", badge_code: "rabanut", status: "approved", cert_url: null, created_at: "2025-12-01T10:00:00" };

  it("says so, says what to do, and claims no badge on the page", async () => {
    api.get.mockResolvedValue({ data: [APPROVED] });
    renderCard(LAPSED);
    await waitFor(() =>
      expect(screen.getByTestId("kashrut-lapsed")).toHaveTextContent(`${K.lapsed} ${K.lapsed_next}`),
    );
    expect(screen.queryByText(K.intro)).toBeNull();
    expect(screen.queryByText(K.approved_heading)).toBeNull();
    expect(screen.queryByTestId("kashrut-missing-cert")).toBeNull();
    // She may also say there is no certificate any more.
    expect(screen.getByTestId("kashrut-none-switch")).toBeInTheDocument();
  });

  it("does not ask for a photo while a new request waits", async () => {
    api.get.mockResolvedValue({
      data: [APPROVED, { id: "p1", badge_code: "rabanut", status: "pending", cert_url: "x", created_at: "2026-12-01T10:00:00" }],
    });
    renderCard(LAPSED);
    expect(await screen.findByText(K.status_pending)).toBeInTheDocument();
    expect(screen.getByTestId("kashrut-lapsed")).toHaveTextContent(`${K.lapsed} ${K.lapsed_pending}`);
    expect(screen.queryByTestId("kashrut-none-switch")).toBeNull();
  });

  it.each([
    ["a current certificate", { ...LAPSED, has_current_kashrut: true }],
    ["a server that does not say", { ...LAPSED, has_current_kashrut: undefined }],
    ["a badge nobody verified", { ...LAPSED, kashrut_verified_at: null }],
    ["no badge at all", { kashrut_badges: [], has_current_kashrut: false }],
  ])("shows no notice for %s", async (_name, profile) => {
    renderCard(profile);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByTestId("kashrut-lapsed")).toBeNull();
  });
});
