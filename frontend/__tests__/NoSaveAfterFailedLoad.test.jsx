/**
 * A screen whose read failed must not be able to save: these saves send the
 * whole record, so saving the empty or default form erased what was there.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, renderHook, screen, fireEvent, act, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { SWRConfig } from "swr";
import he from "../messages/he.json";
import api from "@/lib/api";
import AlertPrefsPanel from "@/components/AlertPrefsPanel";
import RescueTab from "@/components/dashboard/RescueTab";
import AdminContentPage from "@/app/[locale]/admin/content/page";
import AdminSettingsPage from "@/app/[locale]/admin/settings/page";
import AdminReviewChecklist from "@/app/[locale]/admin/producers/AdminReviewChecklist";
import { useReviewChecklist } from "@/app/[locale]/admin/producers/use-review-checklist";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
const ROUTER = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER, useSearchParams: () => new URLSearchParams() }));
vi.mock("@/i18n/navigation", async () => ({
  useRouter: () => ROUTER,
  usePathname: () => "/",
  Link: (await vi.importActual("next/link")).default,
}));
const AUTH = { user: { id: "u1", role: "producer", producer_status: "approved", phone: "0500000000" }, loading: false, updateProfile: vi.fn(), refreshUser: vi.fn() };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => AUTH, useOptionalAuth: () => AUTH }));

let failing; // the routes that answer 429
let answers; // url → data
beforeEach(() => {
  vi.clearAllMocks();
  failing = new Set();
  answers = {};
  api.get.mockImplementation((url) =>
    failing.has(url) ? Promise.reject({ response: { status: 429, data: {} } }) : Promise.resolve({ data: answers[url] ?? [] }),
  );
  api.put.mockResolvedValue({ data: {} });
});

const Providers = ({ children }) => (
  <SWRConfig value={{ provider: () => new Map() }}>
    <NextIntlClientProvider locale="he" messages={he} onError={(e) => { throw e; }}>{children}</NextIntlClientProvider>
  </SWRConfig>
);
const show = (ui) => render(ui, { wrapper: Providers });

describe("the category list", () => {
  it("a failed read is an error with a retry, never «no categories»", async () => {
    failing.add("/admin/categories");
    show(<AdminContentPage />);
    fireEvent.click(await screen.findByRole("button", { name: he.admin.content.tabs.categories }));
    expect(await screen.findByTestId("admin-categories-load-error")).toBeInTheDocument();
    expect(screen.queryByText(he.admin.content.categories.empty)).toBeNull();
    failing.clear();
    fireEvent.click(screen.getByTestId("admin-categories-load-error-retry"));
    expect(await screen.findByText(he.admin.content.categories.empty)).toBeInTheDocument();
  });
});

describe("the alert choices", () => {
  const URL = "/users/me/favorites/p1/alerts";
  const T = he.sweep_tail.alert_prefs;
  const SAVED = {
    enabled: true, notify_new_event: false, notify_new_product: false, notify_delivery_area: false, notify_new_recipe: false,
    notify_new_group_buy: false, notify_new_rescue: false, notify_new_post: true, whatsapp_opt_in: true,
  };

  it("a failed read shows no default choices and no save; the retry brings hers", async () => {
    answers[URL] = SAVED;
    failing.add(URL);
    const onClose = vi.fn();
    show(<AlertPrefsPanel producerId="p1" producerName="מאפייה" onClose={onClose} />);
    expect(await screen.findByTestId("alert-prefs-error")).toBeInTheDocument();
    expect(screen.queryByText(T.save_cta)).toBeNull();
    expect(screen.queryAllByRole("switch")).toHaveLength(0);
    expect(screen.getByLabelText(T.close_aria)).toBeInTheDocument(); // still a way out
    failing.clear();
    fireEvent.click(screen.getByTestId("alert-prefs-error-retry"));
    fireEvent.click(await screen.findByText(T.save_cta));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(api.put.mock.calls[0][1]).toMatchObject({ notify_new_event: false, notify_new_post: true, whatsapp_opt_in: true });
  });
});

describe("what is in the rescue bag", () => {
  const URL = "/producers/me/rescue/typical-items";
  beforeEach(() => {
    answers["/producers/me"] = { name: "מאפייה", status: "approved" };
    answers[URL] = { items: ["לחם", "עוגיות"], allergens: ["gluten"] };
  });

  it("a failed read offers no empty field to save; the retry brings the list", async () => {
    failing.add(URL);
    show(<RescueTab />);
    expect(await screen.findByTestId("rescue-items-error")).toBeInTheDocument();
    expect(screen.queryByTestId("rescue-items-input")).toBeNull();
    expect(screen.queryByTestId("rescue-items-save")).toBeNull();
    failing.clear();
    fireEvent.click(screen.getByTestId("rescue-items-error-retry"));
    fireEvent.click(await screen.findByTestId("rescue-items-toggle"));
    expect(await screen.findByTestId("rescue-items-input")).toHaveValue("לחם, עוגיות");
    fireEvent.click(screen.getByTestId("rescue-items-save"));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith(URL, { items: ["לחם", "עוגיות"], allergens: ["gluten"], seen: { items: ["לחם", "עוגיות"], allergens: ["gluten"] } }));
  });

  it("nor can it be saved while the read is on its way", async () => {
    const get = api.get.getMockImplementation();
    api.get.mockImplementation((url) => (url === URL ? new Promise(() => {}) : get(url)));
    show(<RescueTab />);
    // MEH-4480: the form and the settings wait for every read, so there is nothing to save yet.
    await waitFor(() => expect(api.get).toHaveBeenCalledWith("/producers/me/rescue/typical-items"));
    expect(screen.queryByTestId("rescue-items-save")).toBeNull();
    expect(screen.queryByTestId("rescue-items-input")).toBeNull();
  });
});

describe("the admin's «about» text", () => {
  const URL = "/admin/pages/about";
  const T = he.admin.content;

  it("a failed read opens no blank editor; the retry brings the text", async () => {
    answers[URL] = { slug: "about", title: "אודות", body: "הטקסט הקיים" };
    failing.add(URL);
    show(<AdminContentPage />);
    fireEvent.click(await screen.findByText(T.tabs.about));
    expect(await screen.findByTestId("admin-page-load-error")).toBeInTheDocument();
    expect(screen.queryByText(T.page_editor.save)).toBeNull();
    failing.clear();
    fireEvent.click(screen.getByTestId("admin-page-load-error-retry"));
    expect(await screen.findByDisplayValue("הטקסט הקיים")).toBeInTheDocument();
    expect(screen.getByText(T.page_editor.save)).toBeEnabled();
  });
});

describe("a save that lands after the admin moved to the other page", () => {
  it("does not put the «about» text in the terms editor", async () => {
    const T = he.admin.content;
    answers["/admin/pages/about"] = { slug: "about", title: "חזון", body: "טקסט החזון" };
    answers["/admin/pages/terms"] = { slug: "terms", title: "תנאים", body: "טקסט התנאים" };
    let saved;
    api.put.mockImplementation(() => new Promise((ok) => { saved = () => ok({ data: {} }); }));
    show(<AdminContentPage />);
    fireEvent.click(await screen.findByText(T.tabs.about));
    await screen.findByDisplayValue("טקסט החזון");
    fireEvent.click(screen.getByText(T.page_editor.save));
    const get = api.get.getMockImplementation();
    let answerTerms;
    api.get.mockImplementation((url) => (url === "/admin/pages/terms" ? new Promise((ok) => { answerTerms = () => ok({ data: answers[url] }); }) : get(url)));
    fireEvent.click(screen.getByText(T.tabs.terms));
    await act(async () => saved());
    await act(async () => answerTerms());
    expect(await screen.findByDisplayValue("טקסט התנאים")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("טקסט החזון")).toBeNull();
  });
});

describe("the admin's vacation mode", () => {
  const URL = "/admin/settings/vacation";
  const LABEL = he.admin.settings.sections.vacation_active;

  it("a failed read does not show «off»; the retry brings the real state", async () => {
    answers["/admin/settings"] = {};
    answers["/auth/passkey"] = { passkeys: [], has_password: true, recovery_codes_left: 0 };
    answers[URL] = { active: true, return_date: "2027-01-03" };
    failing.add(URL);
    show(<AdminSettingsPage />);
    expect(await screen.findByTestId("admin-vacation-load-error")).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: LABEL })).toBeNull();
    failing.clear();
    fireEvent.click(screen.getByTestId("admin-vacation-load-error-retry"));
    expect(await screen.findByRole("switch", { name: LABEL })).toBeChecked();
  });
});

describe("the recorded review checks of a business", () => {
  const URL = "/admin/producers/p1/review-checks";
  const ITEMS = [{ id: "i1", label: "פרטים" }, { id: "i2", label: "תמונות" }];
  const T = he.admin.producers.review.checklist;
  const checks = (...ids) => ({ producer_id: "p1", checks: ids.map((item_id) => ({ item_id })) });

  function Row() {
    const c = useReviewChecklist(vi.fn());
    return (
      <AdminReviewChecklist open={c.openId === "p1"} onToggleOpen={() => c.toggleOpen("p1")} checkedIds={c.checked.p1}
        onToggleItem={(id) => c.toggleItem("p1", id)} items={c.items} itemsError={c.itemsError} onReloadItems={c.reloadItems}
        checksRead={c.checksRead.p1} onReloadChecks={() => c.loadChecks("p1")} saving={false} producer={null} />
    );
  }
  beforeEach(() => {
    answers["/admin/checklist-items"] = ITEMS;
    answers[URL] = checks("i1");
    api.put.mockImplementation((_u, body) => Promise.resolve({ data: checks(...body.item_ids) }));
  });

  it("a failed read locks the boxes; after the retry a new tick keeps the old one", async () => {
    failing.add(URL);
    show(<Row />);
    fireEvent.click(await screen.findByText(T.title));
    expect(await screen.findByTestId("review-checks-error")).toBeInTheDocument();
    for (const box of screen.getAllByRole("checkbox")) expect(box).toBeDisabled();
    failing.clear();
    fireEvent.click(screen.getByTestId("review-checks-error-retry"));
    await waitFor(() => expect(screen.getByLabelText("פרטים")).toBeChecked());
    expect(screen.queryByTestId("review-checks-error")).toBeNull();
    fireEvent.click(screen.getByLabelText("תמונות"));
    expect(api.put).toHaveBeenCalledWith(URL, { item_ids: ["i1", "i2"] });
  });

  it("a reopened row whose re-read fails keeps its ticks on screen, locked", async () => {
    show(<Row />);
    fireEvent.click(await screen.findByText(T.title));
    await waitFor(() => expect(screen.getByLabelText("פרטים")).toBeChecked());
    fireEvent.click(screen.getByText(T.title));
    failing.add(URL);
    fireEvent.click(screen.getByText(T.title));
    expect(await screen.findByTestId("review-checks-error")).toBeInTheDocument();
    expect(screen.getByLabelText("פרטים")).toBeChecked();
    expect(screen.getByLabelText("תמונות")).toBeDisabled();
  });

  it("a slow answer to the first tick does not drop the second", async () => {
    answers[URL] = checks();
    const waiting = [];
    api.put.mockImplementation((_u, body) => new Promise((ok) => waiting.push(() => ok({ data: checks(...body.item_ids) }))));
    show(<Row />);
    fireEvent.click(await screen.findByText(T.title));
    await waitFor(() => expect(screen.getByLabelText("פרטים")).toBeEnabled());
    fireEvent.click(screen.getByLabelText("פרטים"));
    fireEvent.click(screen.getByLabelText("תמונות"));
    await act(async () => waiting[0]());
    expect(screen.getByLabelText("תמונות")).toBeChecked();
  });

  it("the hook itself refuses a tick while the recorded ones are unknown", async () => {
    const { result } = renderHook(() => useReviewChecklist(vi.fn()), { wrapper: Providers });
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    await act(async () => result.current.toggleItem("p1", "i2"));
    expect(api.put).not.toHaveBeenCalled();
  });
});
