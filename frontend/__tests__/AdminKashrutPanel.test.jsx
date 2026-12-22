// MEH-3081: the admin attaches a kashrut certificate for a business with no
// owner account (19 «כשר» about texts, 18 of them with nobody to upload).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { pickDate, dateValue } from "./helpers/pick-date";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import AdminKashrutPanel from "@/components/admin/AdminKashrutPanel";

vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), get: vi.fn() } }));
// MEH-4238: the AI reading has its own test (AdminKashrutCertReading.test.jsx).
// Here a stand-in hands over the date the reader would, so the post order
// below stays the decision calls only.
const reading = vi.hoisted(() => ({ expiry: null, seen: [] }));
vi.mock("@/components/admin/KashrutCertReading", async () => {
  const { useEffect } = await import("react");
  return {
    default: function FakeReading({ producerId, certUrl, onExpiry }) {
      useEffect(() => {
        reading.seen.push({ producerId, certUrl });
        if (reading.expiry) onExpiry(reading.expiry);
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [certUrl]);
      return null;
    },
  };
});

const copy = he.admin.producers.kashrut_grant;
const rabanut = he.kashrut.badges.rabanut.label;
const CERT = "https://res.cloudinary.com/demo/image/upload/cert.jpg";
const mount = (props) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <AdminKashrutPanel producerId="p-9" {...props} />
    </NextIntlClientProvider>,
  );

const fill = async () => {
  fireEvent.change(screen.getByTestId("kashrut-grant-code"), { target: { value: "rabanut" } });
  const file = new File(["x"], "cert.png", { type: "image/png" });
  fireEvent.change(screen.getByTestId("kashrut-grant-file"), { target: { files: [file] } });
  await waitFor(() => expect(screen.getByAltText(copy.cert_label)).toHaveAttribute("src", CERT));
  pickDate(screen.getByTestId("kashrut-grant-expires"), "2027-01-29");
};

describe("AdminKashrutPanel", () => {
  beforeEach(() => {
    api.post.mockReset();
    api.get.mockReset();
    reading.expiry = null;
    reading.seen = [];
  });

  it("MEH-4238: the uploaded photo is read and its printed expiry fills the date", async () => {
    api.post.mockResolvedValueOnce({ data: { url: CERT } });
    reading.expiry = "2027-02-14";
    mount({ badges: [] });
    expect(reading.seen).toEqual([]);
    fireEvent.change(screen.getByTestId("kashrut-grant-file"), {
      target: { files: [new File(["x"], "cert.png", { type: "image/png" })] },
    });
    await waitFor(() => expect(dateValue(screen.getByTestId("kashrut-grant-expires"))).toBe("2027-02-14"));
    expect(reading.seen).toEqual([{ producerId: "p-9", certUrl: CERT }]);
  });

  it("with no badge: says so, and the submit waits for code, photo and date", async () => {
    api.post.mockResolvedValueOnce({ data: { url: CERT } });
    mount({ badges: [] });
    expect(screen.getByTestId("kashrut-grant-none")).toHaveTextContent(copy.none);
    expect(screen.getByTestId("kashrut-grant-submit")).toBeDisabled();
    await fill();
    expect(screen.getByTestId("kashrut-grant-submit")).toBeEnabled();
  });

  it("MEH-4159: the date hint for a lab test shows for that badge only", () => {
    mount({ badges: [] });
    const pick = (value) => fireEvent.change(screen.getByTestId("kashrut-grant-code"), { target: { value } });
    pick("organic-certified");
    expect(screen.queryByTestId("grant-lab-hint")).toBeNull();
    pick("olive-oil-lab");
    expect(screen.getByTestId("grant-lab-hint")).toHaveTextContent(he.admin.kashrut.approve_modal.lab_hint);
  });

  it("uploads the photo, grants, and shows the badge the server now holds", async () => {
    api.post
      .mockResolvedValueOnce({ data: { url: CERT } })
      .mockResolvedValueOnce({
        data: {
          id: "11111111-1111-4111-8111-111111111111",
          producer_id: "22222222-2222-4222-8222-222222222222",
          badge_code: "rabanut",
          cert_url: CERT,
          status: "approved",
          notes: "צורף על ידי אדמין",
          created_at: "2026-11-27T10:00:00",
          producer_name: "המתססה",
        },
      });
    api.get.mockResolvedValueOnce({
      data: { kashrut_badges: ["rabanut"], kashrut_verified_at: "2026-11-27T10:00:00", kashrut_expires_at: "2027-01-29T21:59:59" },
    });
    mount({ badges: [] });
    await fill();
    fireEvent.click(screen.getByTestId("kashrut-grant-submit"));
    await waitFor(() => expect(screen.getByTestId("kashrut-grant-done")).toHaveTextContent(copy.done));
    expect(api.post).toHaveBeenNthCalledWith(1, "/upload/kashrut-cert", expect.any(FormData));
    expect(api.post).toHaveBeenNthCalledWith(2, "/admin/producers/p-9/kashrut", {
      badge_code: "rabanut",
      cert_url: CERT,
      expires_on: "2027-01-29",
    });
    expect(screen.queryByTestId("kashrut-grant-none")).toBeNull();
    expect(screen.getByTestId("kashrut-grant-panel")).toHaveTextContent(rabanut);
  });

  // MEH-4159: an organic certificate is not kashrut, so the kashrut strip and
  // «אין לבית העסק תג כשרות» stay as they were, also when the re-read fails.
  it.each([
    ["re-read answers", () => api.get.mockResolvedValueOnce({ data: { kashrut_badges: null, kashrut_verified_at: "2026-11-27T10:00:00" } })],
    ["re-read fails", () => api.get.mockRejectedValueOnce(new Error("network"))],
  ])("a certificate badge is added without touching kashrut (%s)", async (_name, answer) => {
    api.post.mockResolvedValueOnce({ data: { url: CERT } }).mockResolvedValueOnce({
      data: {
        id: "11111111-1111-4111-8111-111111111111",
        producer_id: "22222222-2222-4222-8222-222222222222",
        badge_code: "organic-certified",
        cert_url: CERT,
        status: "approved",
        notes: null,
        expires_on: "2027-01-29",
        created_at: "2026-11-27T10:00:00",
        producer_name: null,
      },
    });
    answer();
    mount({ badges: [] });
    await fill();
    fireEvent.change(screen.getByTestId("kashrut-grant-code"), { target: { value: "organic-certified" } });
    fireEvent.click(screen.getByTestId("kashrut-grant-submit"));
    expect(await screen.findByTestId("kashrut-grant-done")).toHaveTextContent(copy.done);
    expect(screen.getByTestId("kashrut-grant-none")).toBeInTheDocument();
    expect(api.post).toHaveBeenLastCalledWith("/admin/producers/p-9/kashrut", {
      badge_code: "organic-certified", cert_url: CERT, expires_on: "2027-01-29",
    });
  });

  it("a failed re-read after a successful grant still reads as added", async () => {
    api.post
      .mockResolvedValueOnce({ data: { url: CERT } })
      .mockResolvedValueOnce({
        data: {
          id: "11111111-1111-4111-8111-111111111111",
          producer_id: "22222222-2222-4222-8222-222222222222",
          badge_code: "rabanut",
          cert_url: CERT,
          status: "approved",
          notes: null,
          created_at: "2026-11-27T10:00:00",
          producer_name: null,
        },
      });
    api.get.mockRejectedValueOnce(new Error("network"));
    mount({ badges: [] });
    await fill();
    fireEvent.click(screen.getByTestId("kashrut-grant-submit"));
    expect(await screen.findByTestId("kashrut-grant-done")).toBeInTheDocument();
    expect(screen.queryByTestId("kashrut-grant-error")).toBeNull();
    expect(screen.getByTestId("kashrut-grant-panel")).toHaveTextContent(rabanut);
  });

  it("an expired badge reads as none (it is gone from the page too)", () => {
    mount({ badges: ["rabanut"], verifiedAt: "2026-01-01T10:00:00", expiresAt: "2026-02-01T00:00:00" });
    expect(screen.getByTestId("kashrut-grant-none")).toBeInTheDocument();
  });

  it("an organizer gets no panel", () => {
    mount({ kind: "organizer" });
    expect(screen.queryByTestId("kashrut-grant-panel")).toBeNull();
  });

  it("with badges already on: shows them instead of the none line", () => {
    mount({ badges: ["rabanut", "mehadrin"], verifiedAt: "2026-11-01T10:00:00", expiresAt: "2099-01-01T00:00:00" });
    expect(screen.queryByTestId("kashrut-grant-none")).toBeNull();
    const panel = screen.getByTestId("kashrut-grant-panel");
    expect(panel).toHaveTextContent(rabanut);
    expect(panel).toHaveTextContent(he.kashrut.badges.mehadrin.label);
  });

  it("shows the server's Hebrew detail when the grant is refused", async () => {
    api.post
      .mockResolvedValueOnce({ data: { url: CERT } })
      .mockRejectedValueOnce({ response: { data: { detail: "קוד תג לא תקין" } } });
    mount({ badges: [] });
    await fill();
    fireEvent.click(screen.getByTestId("kashrut-grant-submit"));
    await waitFor(() => expect(screen.getByTestId("kashrut-grant-error")).toHaveTextContent("קוד תג לא תקין"));
    expect(screen.getByTestId("kashrut-grant-none")).toBeInTheDocument();
  });
});
