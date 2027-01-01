import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { pickDate, dateValue } from "./helpers/pick-date";
import { NextIntlClientProvider } from "next-intl";
import { FreshSwr } from "./helpers/fresh-swr";
import he from "../messages/he.json";
import AdminKashrutPage from "@/app/[locale]/admin/kashrut/page";
import AdminKashrutPanel from "@/components/admin/AdminKashrutPanel";

// MEH-4238: the approval dialog asks the AI to read the certificate and fills
// the printed expiry. Harness copied from AdminKashrutPage.test.jsx (MEH-2280);
// its original header follows.
//
// MEH-2280: unit coverage for the /admin/kashrut verification queue, measured
// at 0/57 statements by the MEH-1980 gap report. Legally sensitive surface:
// kosher is admin-verified under חוק איסור הונאה בכשרות (labels.md), so the
// one invariant this file owns beyond the state machine is that the page
// never shows an «מאומת» state from anything the business declared about
// itself. The verified-only listing rule itself (`producer_listing.py`
// `_kosher_condition`) is backend-owned and is NOT re-tested here.
//
// Rendered under the REAL NextIntlClientProvider + he.json: `load` lists `t`
// in its useCallback deps (kashrut/page.js:56) and the mount effect depends on
// `load`, so a per-render `t` mock would refetch on every render and the
// loading flag would never settle. Same reasoning as
// AdminExperiencesPage.test.jsx / EditTabCategoriesCard.test.jsx.

const REQUEST = {
  id: "k1",
  producer_id: "p1",
  producer_name: "מחלבת הגליל",
  badge_code: "rabanut",
  cert_url: "https://res.cloudinary.com/demo/cert.jpg",
  status: "pending",
  notes: null,
  created_at: "2026-10-01T08:00:00Z",
};

const ROWS = [
  REQUEST,
  { ...REQUEST, id: "k2", producer_name: "מאפיית השכונה", badge_code: "organic-certified", cert_url: null },
  { ...REQUEST, id: "k3", producer_name: "יקב ההר", badge_code: "not-a-known-code", notes: "נשלח שוב" },
];

const apiMock = vi.hoisted(() => {
  const state = { rows: [], getError: null, postError: null, reminders: null, reading: null, readError: null, uploads: [], readings: null };
  return {
    state,
    get: vi.fn(() =>
      state.getError ? Promise.reject(state.getError) : Promise.resolve({ data: state.rows }),
    ),
    post: vi.fn((url) => {
      if (state.postError) return Promise.reject(state.postError);
      if (url === "/admin/kashrut/expiry-reminders") return Promise.resolve({ data: state.reminders });
      if (url === "/upload/kashrut-cert") return Promise.resolve({ data: { url: state.uploads.shift() } });
      if (url === "/admin/kashrut/read-cert") {
        if (state.readings) return Promise.resolve({ data: state.readings.shift() });
        return state.readError ? Promise.reject(state.readError) : Promise.resolve({ data: state.reading });
      }
      return Promise.resolve({ data: {} });
    }),
  };
});
vi.mock("@/lib/api", () => ({ default: apiMock }));

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("@/lib/toast", () => ({ showToast: toastMock }));

vi.mock("@/components/InfoTooltip", () => ({ default: () => null }));
vi.mock("@phosphor-icons/react", () => ({
  Camera: (props) => <span {...props} />,
  ImageSquare: (props) => <span {...props} />,
  CalendarBlank: (props) => <span {...props} />,
  ArrowSquareOut: (props) => <span {...props} />,
  SealCheck: (props) => <span {...props} />,
  Certificate: (props) => <span {...props} />,
  UploadSimple: (props) => <span {...props} />,
  StarOfDavid: (props) => <span {...props} />,
  X: (props) => <span {...props} />,
}));

const K = he.admin.kashrut;
const COMMON = he.admin.common;
const BADGES = he.kashrut.badges;

const bodyRows = () => document.querySelectorAll("tbody tr");
const statusSelect = () => screen.getByRole("combobox");
// The reject modal carries no role="dialog"; its panel is the h2's parent.
const rejectPanel = () => screen.getByRole("heading", { name: K.reject_modal.title }).parentElement;
const approvePanel = () => screen.getByRole("heading", { name: K.approve_modal.title }).parentElement;
const revokePanel = () => screen.getByRole("heading", { name: K.revoke_modal.title }).parentElement;

// MEH-4467: the queue is read through useUserApi (lib/use-admin-list.js):
// an admin is signed in, and each render gets its own SWR cache.
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "admin-1", role: "admin" }, loading: false }),
}));

async function renderWith(rows) {
  apiMock.state.rows = rows;
  render(
    <FreshSwr>
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <AdminKashrutPage />
      </NextIntlClientProvider>
    </FreshSwr>,
  );
  // Gate on the loading copy clearing, so a 0-row read below cannot be a
  // read taken during the fetch.
  await waitFor(() => expect(screen.queryByText(COMMON.loading_f)).not.toBeInTheDocument());
}

const CR = K.cert_reading;
const READING = {
  is_certificate: true,
  packaging_stamp: false,
  issuer: "רבנות מטה יהודה",
  level: "כשר פרווה",
  business_name: "מחלבת הגליל",
  expires_on: "2027-01-29",
  expiry_uncertain: false,
  name_match: "match",
  expired: false,
  expiry_in_range: true,
};

beforeEach(() => {
  apiMock.state.rows = [];
  apiMock.state.reading = READING;
  apiMock.state.readError = null;
  apiMock.state.readings = null;
  apiMock.state.uploads = [];
  apiMock.state.postError = null;
  apiMock.get.mockClear();
  apiMock.post.mockClear();
});

async function openApprove(rows = [REQUEST]) {
  await renderWith(rows);
  fireEvent.click(screen.getByRole("button", { name: K.actions.approve }));
  return approvePanel();
}

const dateInput = () => document.getElementById("kashrut-expires-on");

describe("Approval dialog reads the certificate (MEH-4238)", () => {
  it("asks the reader once with the request's business and certificate", async () => {
    await openApprove();
    expect(await screen.findByTestId("cert-reading-result")).toBeInTheDocument();
    const calls = apiMock.post.mock.calls.filter(([u]) => u === "/admin/kashrut/read-cert");
    expect(calls).toEqual([["/admin/kashrut/read-cert", { producer_id: "p1", cert_url: REQUEST.cert_url }]]);
  });

  it("a clean reading fills the date and shows what is printed, with no warning", async () => {
    const panel = await openApprove();
    await waitFor(() => expect(dateValue(dateInput())).toBe("2027-01-29"));
    expect(within(panel).getByText("רבנות מטה יהודה")).toBeInTheDocument();
    expect(within(panel).getByText("29/01/2027")).toBeInTheDocument();
    expect(within(panel).getByText(CR.filled)).toBeInTheDocument();
    expect(within(panel).queryByRole("alert")).toBeNull();
    expect(screen.queryByTestId("kashrut-no-date")).toBeNull();
  });

  it("approve sends the filled date", async () => {
    const panel = await openApprove();
    await waitFor(() => expect(dateValue(dateInput())).toBe("2027-01-29"));
    fireEvent.click(within(panel).getByRole("button", { name: K.approve_modal.submit }));
    await waitFor(() =>
      expect(apiMock.post).toHaveBeenCalledWith("/admin/kashrut/k1/approve", { expires_on: "2027-01-29" }),
    );
  });

  it("a mismatched name and an expired certificate are flagged, and the date is not filled", async () => {
    apiMock.state.reading = { ...READING, name_match: "mismatch", expired: true, expiry_in_range: false, expires_on: "2026-01-01" };
    const panel = await openApprove();
    await waitFor(() => expect(within(panel).getByText(CR.warn.name_mismatch)).toBeInTheDocument());
    expect(within(panel).getByText(CR.warn.expired)).toBeInTheDocument();
    expect(dateInput()).toHaveValue("");
    expect(screen.getByTestId("kashrut-no-date")).toHaveTextContent(K.approve_modal.no_date);
    expect(within(panel).getByRole("button", { name: K.approve_modal.submit })).toBeDisabled();
  });

  it("a stamp printed on a product package gets its own warning, not the generic one", async () => {
    apiMock.state.reading = { ...READING, is_certificate: false, packaging_stamp: true, expires_on: null, expiry_in_range: false };
    const panel = await openApprove();
    await waitFor(() => expect(within(panel).getByText(CR.warn.packaging_stamp)).toBeInTheDocument());
    expect(within(panel).queryByText(CR.warn.not_cert)).not.toBeInTheDocument();
    expect(dateInput()).toHaveValue("");
  });

  it("no printed date → the no-date warning, field left empty", async () => {
    apiMock.state.reading = { ...READING, expires_on: null, expiry_in_range: false };
    const panel = await openApprove();
    await waitFor(() => expect(within(panel).getByText(CR.warn.no_date)).toBeInTheDocument());
    expect(dateInput()).toHaveValue("");
  });

  it("a date the admin typed before the reading arrived is kept, and «filled» is not claimed", async () => {
    let resolve;
    apiMock.post.mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
    const panel = await openApprove();
    pickDate(dateInput(), "2027-03-01");
    resolve({ data: READING });
    expect(await screen.findByTestId("cert-reading-result")).toBeInTheDocument();
    expect(dateValue(dateInput())).toBe("2027-03-01");
    expect(within(panel).queryByText(CR.filled)).toBeNull();
  });

  it("a date beyond the approve window is flagged and not filled", async () => {
    apiMock.state.reading = { ...READING, expires_on: "2029-01-01", expiry_in_range: false };
    const panel = await openApprove();
    await waitFor(() => expect(within(panel).getByText(CR.warn.out_of_range)).toBeInTheDocument());
    expect(dateInput()).toHaveValue("");
    expect(within(panel).queryByText(CR.filled)).toBeNull();
  });

  it("the reader failing shows the server's message and the admin types the date", async () => {
    apiMock.state.readError = { response: { status: 503, data: { detail: { code: "kashrut_cert_reader_unavailable", message: "x", params: {} } } } };
    const panel = await openApprove();
    await waitFor(() =>
      expect(within(panel).getByText(he.error.api.kashrut_cert_reader_unavailable)).toBeInTheDocument(),
    );
    expect(dateInput()).toHaveValue("");
  });

  it("a request with no certificate never calls the reader", async () => {
    await openApprove([{ ...REQUEST, cert_url: null }]);
    expect(apiMock.post.mock.calls.some(([u]) => u === "/admin/kashrut/read-cert")).toBe(false);
    expect(screen.queryByTestId("cert-reading")).toBeNull();
  });
});

describe("Edit-page attach form reads each photo (MEH-4238)", () => {
  const upload = (name) =>
    fireEvent.change(screen.getByTestId("kashrut-grant-file"), {
      target: { files: [new File(["x"], name, { type: "image/png" })] },
    });
  const expires = () => screen.getByTestId("kashrut-grant-expires");
  const mountPanel = () =>
    render(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <AdminKashrutPanel producerId="p-9" badges={[]} />
      </NextIntlClientProvider>,
    );

  it("a new photo replaces the date the previous photo's reading filled", async () => {
    const photos = ["https://res.cloudinary.com/demo/image/upload/a.jpg", "https://res.cloudinary.com/demo/image/upload/b.jpg"];
    apiMock.state.uploads = [...photos];
    apiMock.state.readings = [READING, { ...READING, expires_on: "2027-06-30" }];
    mountPanel();
    upload("a.png");
    await waitFor(() => expect(dateValue(expires())).toBe("2027-01-29"));
    upload("b.png");
    await waitFor(() => expect(dateValue(expires())).toBe("2027-06-30"));
    const reads = apiMock.post.mock.calls.filter(([u]) => u === "/admin/kashrut/read-cert").map(([, b]) => b.cert_url);
    expect(reads).toEqual(photos);
  });

  it("a date she typed survives a new photo's reading", async () => {
    apiMock.state.uploads = ["https://res.cloudinary.com/demo/image/upload/a.jpg"];
    apiMock.state.readings = [READING];
    mountPanel();
    pickDate(expires(), "2027-04-04");
    upload("a.png");
    expect(await screen.findByTestId("cert-reading-result")).toBeInTheDocument();
    expect(dateValue(expires())).toBe("2027-04-04");
    expect(screen.queryByText(CR.filled)).toBeNull();
  });
});
