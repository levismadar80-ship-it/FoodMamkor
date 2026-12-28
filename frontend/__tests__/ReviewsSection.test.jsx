import { Activity } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, act } from "@testing-library/react";
import { showToast } from "@/lib/toast";
import ReviewsSection, { StarRow } from "@/components/ReviewsSection";
import { COLOR } from "@/lib/color-tokens";
import ReviewExcerpt from "@/app/[locale]/producer/[id]/components/ReviewExcerpt";
// MEH-1426: mocked so the form-open re-ping is observable without a real beacon.
import { pingWhatsAppBeacon, trackContactClick, resendContactClick } from "@/lib/contact-tracking";

// MEH-1039: business-owner reply UI. These tests cover CHUNK C (display +
// owner affordance). The PUT endpoint lands in CHUNK B (reviews.py, blocked
// on MEH-1001); here api.put is mocked, so the UI contract is exercised
// independently of the backend.

vi.mock("next-intl", () => ({
  useTranslations: () => {
    const flat = {
      reply_heading: "תגובת בית העסק",
      reply_add: "הוספת תגובה",
      reply_edit: "עריכת תגובה",
      reply_placeholder: "כתבו תגובה ללקוח…",
      reply_save: "שמירה",
      cancel: "ביטול",
      submit_saving: "בשמירה…",
      owner_only_eyebrow: "מוצג רק לבעלי העסק",
    };
    const t = (key) => flat[key] || key;
    // guest login-prompt path: render the `login` chunk so its href is testable
    t.rich = (key, tags) => (tags && tags.login ? <>{key} {tags.login("login")}</> : key);
    return t;
  },
  useLocale: () => "he",
}));

const { apiMock, authState } = vi.hoisted(() => ({
  apiMock: { get: vi.fn(), post: vi.fn(), put: vi.fn() },
  authState: { user: null },
}));

vi.mock("@/lib/api", () => ({ default: apiMock }));
import { forgetReviewsReads } from "@/lib/reviews-page";
// MEH-1285: the login prompt now uses Link from @/i18n/navigation
// (locale-aware); stub it so next-intl's createNavigation isn't loaded
// under jsdom.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => (
    <a href={typeof href === "string" ? href : "#"} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => authState }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/errors", () => ({ errorMessage: () => "load failed", detailToMessage: (d) => (typeof d === "string" ? d : null) }));
vi.mock("@/components/ui/EmptyState", () => ({ default: () => <div data-testid="empty-state" /> }));
vi.mock("@/lib/contact-tracking", () => ({
  pingWhatsAppBeacon: vi.fn(),
  markWhatsAppClickedLocal: vi.fn(),
  trackContactClick: vi.fn(),
  resendContactClick: vi.fn(),
  CONTACTED_EVENT: "mehamakor:contacted",
  // MEH-2999: the real lookup — both flags live in jsdom's localStorage.
  contactedMethodLocal: (id) =>
    localStorage.getItem(`wa_clicked_${id}`) === "1"
      ? "whatsapp"
      : localStorage.getItem(`contacted_${id}`) || null,
}));
vi.mock("@phosphor-icons/react", () => ({
  CircleNotch: () => null,
  Star: (props) => <span data-testid="icon-star" {...props} />,
  X: (props) => <span {...props} />,
  Plus: (props) => <span {...props} />, // MEH-3034 photo tile
  DotsThreeVertical: (props) => <span {...props} />,
  User: (props) => <span data-testid="icon-user" {...props} />,
  ShieldCheck: (props) => <span data-testid="icon-shield" {...props} />,
  Leaf: (props) => <span data-testid="icon-leaf" {...props} />,
  EyeSlash: (props) => <span data-testid="icon-eyeslash" {...props} />,
  CaretDown: (props) => <span {...props} />,
  ArrowLeft: (props) => <span {...props} />,
  ArrowRight: (props) => <span {...props} />,
}));

// Lazy-load gate: fire the IntersectionObserver callback immediately.
beforeEach(() => {
  authState.user = null;
  authState.loading = false;
  sessionStorage.removeItem("review_draft_stars_p-1");
  apiMock.get.mockReset();
  apiMock.put.mockReset();
  forgetReviewsReads(); // MEH-3836: page-1 reads are joined across components
  global.IntersectionObserver = class {
    constructor(cb) {
      this.cb = cb;
    }
    observe() {
      // A fast scroll queues two entries in one call; only the last is current (MEH-4711).
      this.cb([{ isIntersecting: false }, { isIntersecting: true }]);
    }
    disconnect() {}
  };
});

const withReply = {
  id: "rev-1",
  
  user_name: "לקוחה טובה",
  stars: 5,
  body: "מוצרים מעולים",
  created_at: "2026-07-01T10:00:00",
  reply: "תודה רבה על המילים החמות!",
  reply_at: "2026-07-02T09:00:00",
};

const noReply = {
  id: "rev-2",
  
  user_name: "לקוח נוסף",
  stars: 4,
  body: "טעים",
  created_at: "2026-07-01T11:00:00",
  reply: null,
  reply_at: null,
};

function mockReviews(reviews) {
  apiMock.get.mockResolvedValue({
    data: { reviews, total: reviews.length, page: 1, pages: 1 },
  });
}

describe("ReviewsSection — business reply (MEH-1039)", () => {
  it("renders the review and reply on their Israel date across midnight and year end", async () => {
    mockReviews([{
      ...withReply,
      created_at: "2026-12-31T23:30:00",
      reply_at: "2026-12-31T23:40:00Z",
    }]);
    render(<ReviewsSection producerId="p-1" isOwner={false} />);
    expect(await screen.findByTestId("review-date")).toHaveTextContent("1.1.2027");
    expect(screen.getByTestId("review-reply")).toHaveTextContent("1.1.2027");
  });

  it("renders the reply block + heading when review.reply is present", async () => {
    mockReviews([withReply]);
    render(<ReviewsSection producerId="p-1" isOwner={false} />);
    expect(await screen.findByText("תודה רבה על המילים החמות!")).toBeInTheDocument();
    expect(screen.getByText("תגובת בית העסק")).toBeInTheDocument();
  });

  it("renders nothing for an empty reply (no heading, no owner button as guest)", async () => {
    mockReviews([noReply]);
    render(<ReviewsSection producerId="p-1" isOwner={false} />);
    expect(await screen.findByText("טעים")).toBeInTheDocument();
    expect(screen.queryByText("תגובת בית העסק")).not.toBeInTheDocument();
    expect(screen.queryByText("הוספת תגובה")).not.toBeInTheDocument();
  });

  it("shows the owner affordance: edit for a replied review, add for an empty one", async () => {
    mockReviews([withReply, noReply]);
    render(<ReviewsSection producerId="p-1" isOwner={true} />);
    expect(await screen.findByText("עריכת תגובה")).toBeInTheDocument();
    expect(screen.getByText("הוספת תגובה")).toBeInTheDocument();
  });

  it("owner add flow: opens textarea and PUTs the reply", async () => {
    mockReviews([noReply]);
    apiMock.put.mockResolvedValue({ data: { ...noReply, reply: "שמחנו לשרת!", reply_at: "2026-07-07T00:00:00" } });
    render(<ReviewsSection producerId="p-1" isOwner={true} />);

    fireEvent.click(await screen.findByText("הוספת תגובה"));
    const textarea = screen.getByPlaceholderText("כתבו תגובה ללקוח…");
    fireEvent.change(textarea, { target: { value: "שמחנו לשרת!" } });
    fireEvent.click(screen.getByText("שמירה"));

    await waitFor(() =>
      expect(apiMock.put).toHaveBeenCalledWith("/reviews/rev-2/reply", { reply: "שמחנו לשרת!" }),
    );
    // MEH-4467: the field and its button are gone, so the saved reply is what a screen reader lands on.
    expect(await screen.findByTestId("review-reply")).toHaveFocus();
  });

  it("disables Save until the draft has at least 2 chars", async () => {
    mockReviews([noReply]);
    render(<ReviewsSection producerId="p-1" isOwner={true} />);
    fireEvent.click(await screen.findByText("הוספת תגובה"));
    const saveBtn = screen.getByText("שמירה");
    expect(saveBtn).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText("כתבו תגובה ללקוח…"), { target: { value: "ok" } });
    expect(saveBtn).not.toBeDisabled();
  });
});

describe("ReviewsSection — owner-only eyebrow (MEH-1114)", () => {
  it("shows the 'מוצג רק לבעלי העסק' eyebrow above the owner empty state", async () => {
    mockReviews([]);
    render(<ReviewsSection producerId="p-1" isOwner={true} />);
    expect(await screen.findByText("מוצג רק לבעלי העסק")).toBeInTheDocument();
    expect(screen.getByTestId("empty-state")).toBeInTheDocument();
  });

  it("does NOT show the owner eyebrow (or any empty state) to a reader", async () => {
    mockReviews([]);
    render(<ReviewsSection producerId="p-1" isOwner={false} />);
    // The reader path renders no empty state at all since MEH-2592.
    await waitFor(() => expect(screen.queryByText("loading")).not.toBeInTheDocument());
    expect(screen.queryByTestId("empty-state")).not.toBeInTheDocument();
    expect(screen.queryByText("מוצג רק לבעלי העסק")).not.toBeInTheDocument();
  });
});

describe("ReviewsSection — zero reviews, reader view: no empty state, only the write hint (MEH-2592, 30/10/2026)", () => {
  // Replaces the MEH-1139 "single empty-state box" cells: the reader empty
  // state (Leaf + «עדיין אין ביקורות כאן.» + empty_gate_hint) is retired —
  // Sapir's call, the Google / Airbnb pattern. Unmapped keys fall through the
  // next-intl mock as raw key strings, so assertions target key names.
  it("empty + logged-in non-gated viewer: no leaf, no empty message, the contact invite card alone", async () => {
    authState.user = { id: "u-9", producer_id: null };
    mockReviews([]);
    render(<ReviewsSection producerId="p-1" isOwner={false} />);
    const hint = await screen.findByTestId("reviews-write-hint");
    expect(hint.dataset.mode).toBe("contact");
    expect(hint).toHaveTextContent("invite_hint");
    expect(screen.queryByTestId("icon-leaf")).toBeNull();
    expect(screen.queryByText(/empty_message/)).toBeNull();
    expect(screen.queryByText(/empty_gate_hint/)).toBeNull();
  });

  it("empty + guest: no leaf, no empty message, the login line alone", async () => {
    mockReviews([]);
    render(<ReviewsSection producerId="p-1" isOwner={false} />);
    const hint = await screen.findByTestId("reviews-write-hint");
    expect(within(hint).getByTestId("reviews-star-1")).toBeInTheDocument();
    expect(screen.queryByTestId("icon-leaf")).toBeNull();
    expect(screen.queryByText(/empty_message/)).toBeNull();
  });

  // MEH-2624: a signed-in reader saw the login line until /auth/me answered.
  it("auth still loading: no write hint at all — neither the login line nor the gate line", async () => {
    authState.loading = true;
    mockReviews([]);
    render(<ReviewsSection producerId="p-1" isOwner={false} />);
    // Same moment the guest case asserts at: the reviews fetch has answered.
    await waitFor(() => expect(apiMock.get).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByTestId("reviews-write-hint")).toBeNull();
    // MEH-3871: the card's height is held by an invisible, inert, hidden copy
    // so the sections under it do not jump when auth answers. Nothing in it
    // can be seen, focused or read; no star exists outside it.
    const held = screen.getByTestId("reviews-write-hint-placeholder");
    expect(held).toHaveClass("invisible");
    expect(held).toHaveAttribute("aria-hidden", "true");
    expect(held).toHaveAttribute("inert");
    // The held copy is the guest login card (its stars), and no star is outside it.
    const stars = screen.queryAllByTestId("reviews-star-1");
    expect(stars.length).toBeGreaterThan(0);
    expect(stars.every((el) => held.contains(el))).toBe(true);
  });

  it("empty + owner: the coaching state still renders (owner-only), with no reader hint", async () => {
    authState.user = { id: "u-1", producer_id: "p-1" };
    mockReviews([]);
    render(<ReviewsSection producerId="p-1" isOwner={true} />);
    expect(await screen.findByTestId("empty-state")).toBeInTheDocument();
    expect(screen.queryByTestId("reviews-write-hint")).toBeNull();
  });

  it("reviews exist + logged-in non-gated viewer: the contact invite card", async () => {
    authState.user = { id: "u-9", producer_id: null };
    mockReviews([
      {
        id: "rev-9", user_name: "לקוח", stars: 4, body: "טעים",
        created_at: "2026-07-01T11:00:00", reply: null, reply_at: null,
      },
    ]);
    render(<ReviewsSection producerId="p-1" isOwner={false} />);
    expect((await screen.findByTestId("reviews-write-hint")).dataset.mode).toBe("contact");
  });

  it("a name opening with an emoji keeps the whole glyph in the initial circle (no split surrogate)", async () => {
    mockReviews([
      {
        id: "rev-e", user_name: "🧑‍🍳 דנה", stars: 5, body: "מעולה",
        created_at: "2026-07-01T11:00:00", reply: null, reply_at: null,
      },
    ]);
    render(<ReviewsSection producerId="p-1" isOwner={false} />);
    const initial = await screen.findByTestId("review-initial");
    // Array.from(...)[0] is the first code point: a whole 🧑 (2 UTF-16 units),
    // not its lone high surrogate.
    expect(initial.textContent).toBe("🧑");
  });
});

// MEH-1233 B1: the rating summary must render a fractional 5th star for a 4.7
// average — the pre-fix Math.round painted five FULL stars, reading as a faked
// 5.0. Each star position clips a filled star to `fill*100%`; here we assert the
// 5th wrapper is 70% wide and exactly four are 100%.
describe("ReviewsSection — B1 fractional star fill (MEH-1233)", () => {
  it("avg 4.7 → four full stars + one 70%-filled star (never five full)", async () => {
    apiMock.get.mockResolvedValue({ data: { reviews: [], total: 3, page: 1, pages: 1 } });
    const { container } = render(
      <ReviewsSection producerId="p-1" avgRating={4.7} reviewCount={3} isOwner={false} />,
    );
    // Summary appears once the fetch resolves (total>=3 && avg>0).
    await screen.findByText("4.7");
    const fills = [...container.querySelectorAll("span[style]")]
      .map((el) => el.style.width)
      .filter((w) => w.endsWith("%"));
    expect(fills.filter((w) => w === "100%")).toHaveLength(4);
    expect(fills).toContain("70%");
  });
});

describe("ReviewsSection — WA re-ping on form open (MEH-1426)", () => {
  const PID = "prod-1426";

  beforeEach(() => {
    pingWhatsAppBeacon.mockClear();
    localStorage.clear();
  });

  it("logged-in + wa_clicked flag → opening the form fires ONE authenticated ping (once per mount)", async () => {
    authState.user = { id: "u-9", producer_id: null };
    localStorage.setItem(`wa_clicked_${PID}`, "1");
    mockReviews([]);
    render(<ReviewsSection producerId={PID} />);
    fireEvent.click(await screen.findByTestId("reviews-star-5"));
    expect(pingWhatsAppBeacon).toHaveBeenCalledTimes(1);
    expect(pingWhatsAppBeacon).toHaveBeenCalledWith(PID);
    // Close and reopen — the re-ping must not fire a second time (once per mount).
    fireEvent.click(await screen.findByText("ביטול"));
    fireEvent.click(await screen.findByTestId("reviews-star-5"));
    expect(pingWhatsAppBeacon).toHaveBeenCalledTimes(1);
  });

  it("no wa_clicked flag → gated (no write CTA), no ping", async () => {
    authState.user = { id: "u-9", producer_id: null };
    mockReviews([]);
    render(<ReviewsSection producerId={PID} />);
    await waitFor(() => expect(apiMock.get).toHaveBeenCalled());
    expect(screen.queryByTestId("reviews-write-row")).not.toBeInTheDocument();
    expect(pingWhatsAppBeacon).not.toHaveBeenCalled();
  });

  // MEH-2999: a phone / email / website contact unlocks the form too, and the
  // form-open repair re-sends THAT channel, never a WhatsApp click that did
  // not happen.
  it("logged-in + contacted by phone → the form unlocks; opening it re-sends the phone click once", async () => {
    trackContactClick.mockClear();
    resendContactClick.mockClear();
    authState.user = { id: "u-9", producer_id: null };
    localStorage.setItem(`contacted_${PID}`, "phone");
    mockReviews([]);
    render(<ReviewsSection producerId={PID} />);
    fireEvent.click(await screen.findByTestId("reviews-star-5"));
    // MEH-4094: a re-send, not a new contact — the server row only, so no
    // contact_clicked event and no new contact time for the home card.
    expect(resendContactClick).toHaveBeenCalledTimes(1);
    expect(resendContactClick).toHaveBeenCalledWith(PID, "phone");
    expect(trackContactClick).not.toHaveBeenCalled();
    expect(pingWhatsAppBeacon).not.toHaveBeenCalled();
    expect(screen.queryByTestId("reviews-write-hint")).toBeNull();
  });

  // MEH-2999 review: a tel: / mailto: tap keeps the page, so the card must
  // flip without a reload.
  it("signed in, contact made on THIS page → the card flips to the form at once", async () => {
    authState.user = { id: "u-9", producer_id: null };
    mockReviews([]);
    render(<ReviewsSection producerId={PID} />);
    expect(await screen.findByTestId("reviews-write-hint")).toBeInTheDocument();
    localStorage.setItem(`contacted_${PID}`, "phone");
    act(() => {
      window.dispatchEvent(
        new CustomEvent("mehamakor:contacted", { detail: { producerId: "other-id" } }),
      );
    });
    expect(screen.getByTestId("reviews-write-hint")).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new CustomEvent("mehamakor:contacted", { detail: { producerId: PID } }));
    });
    expect(await screen.findByTestId("reviews-write-row")).toBeInTheDocument();
    expect(screen.queryByTestId("reviews-write-hint")).toBeNull();
  });

  it("guest (not logged in) → no ping even if the local flag is set", async () => {
    authState.user = null;
    localStorage.setItem(`wa_clicked_${PID}`, "1");
    mockReviews([]);
    render(<ReviewsSection producerId={PID} />);
    await waitFor(() => expect(apiMock.get).toHaveBeenCalled());
    expect(pingWhatsAppBeacon).not.toHaveBeenCalled();
  });
});

// MEH-1428 chunk 2 (MEH-2330): the owner's "request a review" link carries a
// signed `rt` token. It is an alternative to the WhatsApp-click gate — the
// server verifies it (reviews.py `_invited_by_token`); the client only has to
// keep it per producer, unlock the form, and forward it as `review_token`.
describe("ReviewsSection — review-invite token (MEH-1428 chunk 2)", () => {
  const PID = "prod-1428";

  const submitReview = async () => {
    fireEvent.click(await screen.findByTestId("reviews-star-5"));
    fireEvent.click(screen.getAllByLabelText("star_aria")[4]);
    fireEvent.change(screen.getByLabelText("body_label"), {
      target: { value: "מוצרים טעימים מאוד, ממליצה" },
    });
    fireEvent.click(screen.getByText("submit"));
    await waitFor(() => expect(apiMock.post).toHaveBeenCalled());
    return apiMock.post.mock.calls[0];
  };

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    apiMock.post.mockReset();
    apiMock.post.mockResolvedValue({
      data: { id: "rev-new", stars: 5, body: "x", created_at: "2026-10-25T10:00:00" },
    });
    authState.user = { id: "u-9", producer_id: null };
    window.history.replaceState({}, "", "/");
  });

  it("?rt= on the page unlocks the form with no WhatsApp click, and the submit forwards it", async () => {
    window.history.replaceState({}, "", `/p/meshek?rt=tok-abc`);
    mockReviews([]);
    render(<ReviewsSection producerId={PID} />);
    const [url, payload] = await submitReview();
    expect(url).toBe(`/producers/${PID}/reviews`);
    expect(payload).toEqual({ stars: 5, body: "מוצרים טעימים מאוד, ממליצה", review_token: "tok-abc" }); // MEH-3625: a first review sends no empty photo list
  });

  it("keeps the token per producer in sessionStorage, so it survives the login detour", async () => {
    window.history.replaceState({}, "", `/p/meshek?rt=tok-abc`);
    mockReviews([]);
    const first = render(<ReviewsSection producerId={PID} />);
    await waitFor(() => expect(sessionStorage.getItem(`review_invite_${PID}`)).toBe("tok-abc"));
    first.unmount();

    // Back from /login: the query string is gone, the token is not.
    window.history.replaceState({}, "", `/p/meshek`);
    render(<ReviewsSection producerId={PID} />);
    const [, payload] = await submitReview();
    expect(payload.review_token).toBe("tok-abc");
  });

  it("a token stored for ANOTHER producer does not unlock this one", async () => {
    sessionStorage.setItem("review_invite_some-other-producer", "tok-other");
    mockReviews([]);
    render(<ReviewsSection producerId={PID} />);
    await waitFor(() => expect(apiMock.get).toHaveBeenCalled());
    expect(screen.queryByTestId("reviews-write-row")).not.toBeInTheDocument();
  });

  it("WhatsApp-click path unchanged: no token in storage → no review_token key in the body", async () => {
    localStorage.setItem(`wa_clicked_${PID}`, "1");
    mockReviews([]);
    render(<ReviewsSection producerId={PID} />);
    const [, payload] = await submitReview();
    expect(payload).toEqual({ stars: 5, body: "מוצרים טעימים מאוד, ממליצה" });
  });

  it("a failed read shows an error with a retry, and a review sent then leaves the saved photos alone", async () => {
    localStorage.setItem(`wa_clicked_${PID}`, "1");
    apiMock.get.mockRejectedValue({ response: { status: 503 } });
    render(<ReviewsSection producerId={PID} reviewCount={2} avgRating={5} />);
    expect(await screen.findByTestId("reviews-load-error")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("reviews-star-5"));
    expect(screen.getByLabelText("body_label")).toBeInTheDocument();
    expect(screen.queryByLabelText("photos_add")).toBeNull();
    expect(screen.queryByTestId("review-photo-add")).toBeNull();
    fireEvent.change(screen.getByLabelText("body_label"), { target: { value: "מוצרים טעימים מאוד, ממליצה" } });
    fireEvent.click(screen.getByText("submit"));
    await waitFor(() => expect(apiMock.post).toHaveBeenCalled());
    expect(apiMock.post.mock.calls[0][1]).not.toHaveProperty("photo_urls");
  });

  it("the photo picker waits until her own review is known: on page 1, or absent", async () => {
    localStorage.setItem(`wa_clicked_${PID}`, "1");
    apiMock.get.mockResolvedValue({ data: { reviews: [noReply], total: 30, page: 1, pages: 3 } });
    const view = render(<ReviewsSection producerId={PID} reviewCount={30} />);
    await screen.findByText("טעים");
    fireEvent.click(screen.getByTestId("reviews-star-5"));
    expect(screen.queryByTestId("review-photo-add")).toBeNull();
    view.unmount();
    apiMock.get.mockResolvedValue({ data: { reviews: [noReply], total: 30, page: 1, pages: 3, can_write_first: true } });
    render(<ReviewsSection producerId={PID} reviewCount={30} />);
    await screen.findByText("טעים");
    fireEvent.click(screen.getByTestId("reviews-star-5"));
    expect(await screen.findByTestId("review-photo-add")).toBeInTheDocument();
  });

  it("a failed «show more» says so and retries the same page", async () => {
    const row = (i) => ({ ...noReply, id: `r${i}`, body: `ביקורת ${i}` });
    apiMock.get.mockResolvedValueOnce({ data: { reviews: [1, 2, 3].map(row), total: 5, page: 1, pages: 2 } });
    render(<ReviewsSection producerId={PID} reviewCount={5} />);
    await screen.findByText("ביקורת 2");
    apiMock.get.mockRejectedValueOnce({ response: { status: 503 } });
    fireEvent.click(screen.getByText("show_all"));
    const retry = await screen.findByTestId("reviews-more-error-retry");
    expect(screen.getByText("ביקורת 1")).toBeInTheDocument();
    apiMock.get.mockResolvedValueOnce({ data: { reviews: [4, 5].map(row), total: 5, page: 2, pages: 2 } });
    fireEvent.click(retry);
    expect(await screen.findByText("ביקורת 5")).toBeInTheDocument();
    expect(screen.queryByTestId("reviews-more-error")).toBeNull();
  });

  it("the retry brings the reviews", async () => {
    apiMock.get.mockRejectedValueOnce({ response: { status: 503 } });
    render(<ReviewsSection producerId={PID} reviewCount={2} avgRating={5} />);
    const retry = await screen.findByTestId("reviews-load-error-retry");
    mockReviews([withReply, noReply]);
    fireEvent.click(retry);
    expect(await screen.findByText("מוצרים מעולים")).toBeInTheDocument();
    expect(screen.queryByTestId("reviews-load-error")).toBeNull();
  });

  it("an opened review whose last photo is removed still sends the empty list", async () => {
    localStorage.setItem(`wa_clicked_${PID}`, "1");
    mockReviews([{ ...noReply, is_mine: true, body: "טעים מאוד ומומלץ", photos: ["https://res.cloudinary.com/demo/image/upload/v1/a.jpg"] }]);
    render(<ReviewsSection producerId={PID} reviewCount={1} />);
    fireEvent.click(await screen.findByTestId("reviews-star-4"));
    fireEvent.click(await screen.findByTestId("review-photo-remove"));
    fireEvent.click(screen.getByText("submit"));
    await waitFor(() => expect(apiMock.post).toHaveBeenCalled());
    expect(apiMock.post.mock.calls[0][1].photo_urls).toEqual([]);
  });

  it("the owner never gets the form, token or not", async () => {
    authState.user = { id: "u-owner", producer_id: PID };
    window.history.replaceState({}, "", `/p/meshek?rt=tok-abc`);
    mockReviews([]);
    render(<ReviewsSection producerId={PID} isOwner />);
    await waitFor(() => expect(apiMock.get).toHaveBeenCalled());
    expect(screen.queryByTestId("reviews-write-row")).not.toBeInTheDocument();
  });

  it("guest with the link: the login prompt returns to this page's reviews, token in the URL", async () => {
    authState.user = null;
    window.history.replaceState({}, "", `/p/meshek?rt=tok-abc`);
    mockReviews([]);
    render(<ReviewsSection producerId={PID} />);
    await waitFor(() => expect(sessionStorage.getItem(`review_invite_${PID}`)).toBe("tok-abc"));
    // MEH-3130: the star opens the login prompt; its «היכנסו» carries the return.
    fireEvent.click(await screen.findByTestId("reviews-star-1"));
    const dialog = await screen.findByRole("dialog");
    const link = within(dialog).getByRole("link");
    expect(link.getAttribute("href")).toBe(
      `/login?redirect=${encodeURIComponent("/p/meshek?rt=tok-abc#reviews")}`,
    );
  });

  it("storage blocked (SecurityError): the token in the URL still unlocks and is sent", async () => {
    window.history.replaceState({}, "", `/p/meshek?rt=tok-abc`);
    const blocked = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    const getSpy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
    const setSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
    try {
      mockReviews([]);
      render(<ReviewsSection producerId={PID} />);
      const [, payload] = await submitReview();
      expect(payload.review_token).toBe("tok-abc");
    } finally {
      getSpy.mockRestore();
      setSpy.mockRestore();
    }
  });

  it("an empty ?rt= stores nothing and unlocks nothing", async () => {
    window.history.replaceState({}, "", `/p/meshek?rt=`);
    mockReviews([]);
    render(<ReviewsSection producerId={PID} />);
    await waitFor(() => expect(apiMock.get).toHaveBeenCalled());
    expect(sessionStorage.getItem(`review_invite_${PID}`)).toBeNull();
    expect(screen.queryByTestId("reviews-write-row")).not.toBeInTheDocument();
  });
});

// MEH-2592 — the reviews look: one-line summary, initial + name + date with the
// stars under the name, the business reply as a side rule, the write-a-review
// gate as a quiet line UNDER the list, and a full-width "show more".
describe("ReviewsSection — reviews look (MEH-2592)", () => {
  const following = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  it("summary is one row (number · stars · count), not a centred box", async () => {
    apiMock.get.mockResolvedValue({ data: { reviews: [], total: 3, page: 1, pages: 1 } });
    render(<ReviewsSection producerId="p-1" avgRating={4.7} reviewCount={3} />);
    const number = await screen.findByText("4.7");
    const summary = screen.getByTestId("reviews-summary");
    expect(summary).toContainElement(number);
    expect(summary).toContainElement(screen.getByRole("img"));
    expect(summary).toContainElement(screen.getByText("summary_count"));
    expect(screen.queryByText("(3)")).not.toBeInTheDocument(); // once, not also in the heading
    expect(summary.className).toContain("flex");
    expect(summary.className).not.toContain("text-center");
  });

  it("with no summary the heading says the count (MEH-4467)", async () => {
    apiMock.get.mockResolvedValue({ data: { reviews: [], total: 2, page: 1, pages: 1 } });
    render(<ReviewsSection producerId="p-1" reviewCount={2} />);
    expect(await screen.findByText("(2)")).toBeInTheDocument();
    expect(screen.queryByText("summary_count")).not.toBeInTheDocument();
  });

  it("each review: initial circle, then name; its stars sit under the name", async () => {
    mockReviews([noReply]);
    render(<ReviewsSection producerId="p-1" />);
    const name = await screen.findByText(/^לקוח/);
    const initial = screen.getByTestId("review-initial");
    expect(initial).toHaveTextContent("ל");
    expect(following(initial, name)).toBe(true);
    const stars = screen.getByRole("img");
    expect(following(name, stars)).toBe(true);
    // the stars share the name's column, not a far-edge sibling of it
    expect(name.parentElement).toContainElement(stars);
  });

  it("business reply is a side rule, not a green box", async () => {
    mockReviews([withReply]);
    render(<ReviewsSection producerId="p-1" />);
    await screen.findByText("תודה רבה על המילים החמות!");
    const reply = screen.getByTestId("review-reply");
    expect(reply.className).toContain("border-s-2");
    expect(reply.className).not.toContain("bg-green-50");
  });

  // MEH-2999 → 13/11/2026 (option ד): the invite is Google's row — no box,
  // five separate star links, the business named in the question.
  it("guest: the invite row sits UNDER the reviews; each star is a button (MEH-3130: no bare /login link)", async () => {
    authState.user = null;
    mockReviews([noReply]);
    render(<ReviewsSection producerId="p-1" producerName="משק ברק" />);
    const body = await screen.findByText("טעים");
    const hint = screen.getByTestId("reviews-write-hint");
    const group = within(hint).getByTestId("reviews-invite-stars");
    expect(group.getAttribute("aria-label")).toBe("invite_title");
    for (let n = 1; n <= 5; n += 1) {
      const star = within(group).getByTestId(`reviews-star-${n}`);
      expect(star.tagName).toBe("BUTTON");
      expect(star.getAttribute("href")).toBeNull();
    }
    expect(within(group).getAllByTestId("icon-star")).toHaveLength(5);
    // MEH-4301: the visible line drops the name (it sits right under the
    // assistant box that already says it); the star group's label keeps it.
    expect(within(hint).getByTestId("reviews-invite-title").textContent).toBe("invite_title_on_page");
    expect(hint).toHaveTextContent("invite_hint");
    expect(following(body, hint)).toBe(true);
    // No white box: a hairline on top, no card surface.
    expect(hint.className).toContain("border-t");
    expect(hint.className).not.toContain("bg-surface-card");
    expect(hint.className).not.toContain("rounded");
  });

  it("guest: the tapped star is kept, and the form opens with it once the reader may write", async () => {
    authState.user = null;
    mockReviews([]);
    const { unmount } = render(<ReviewsSection producerId="p-1" />);
    fireEvent.click(await screen.findByTestId("reviews-star-4"));
    expect(sessionStorage.getItem("review_draft_stars_p-1")).toBe("4");
    unmount();
    // Back from sign-in, already contacted: the form is open with 4 stars.
    authState.user = { id: "u-9", producer_id: null };
    localStorage.setItem("contacted_p-1", "phone");
    resendContactClick.mockClear();
    try {
      render(<ReviewsSection producerId="p-1" />);
      await screen.findByText("form_heading");
      const picked = screen.getAllByTestId("icon-star").filter((el) => el.getAttribute("weight") === "fill");
      expect(picked).toHaveLength(4);
      expect(sessionStorage.getItem("review_draft_stars_p-1")).toBeNull();
      expect(screen.queryByTestId("reviews-write-row")).toBeNull();
      // MEH-1426: opening the form re-sends the contact once, on its channel
      // (MEH-4467: from the after-commit effect, not the render).
      expect(resendContactClick).toHaveBeenCalledTimes(1);
      expect(resendContactClick).toHaveBeenCalledWith("p-1", "phone");
    } finally {
      localStorage.removeItem("contacted_p-1");
    }
  });

  it("may write: the same row; a star opens the form, no box, with that star chosen", async () => {
    authState.user = { id: "u-9", producer_id: null };
    localStorage.setItem("contacted_p-1", "phone");
    try {
      mockReviews([noReply]);
      render(<ReviewsSection producerId="p-1" />);
      const row = await screen.findByTestId("reviews-write-row");
      expect(row.className).toContain("border-t");
      expect(screen.queryByText("write_cta")).toBeNull();
      fireEvent.click(within(row).getByTestId("reviews-star-3"));
      const form = await screen.findByTestId("reviews-form");
      expect(form.className).not.toMatch(/bg-surface|rounded/);
      const pressed = within(form).getAllByRole("button", { pressed: true });
      expect(pressed).toHaveLength(1);
      expect(pressed[0].dataset.testid).toBe("reviews-star-3");
    } finally {
      localStorage.removeItem("contacted_p-1");
    }
  });

  it("owner: a kept star never opens the form", async () => {
    sessionStorage.setItem("review_draft_stars_p-1", "5");
    authState.user = { id: "u-o", producer_id: "p-1" };
    localStorage.setItem("contacted_p-1", "phone");
    try {
      mockReviews([]);
      render(<ReviewsSection producerId="p-1" isOwner />);
      await waitFor(() => expect(apiMock.get).toHaveBeenCalled());
      expect(screen.queryByText("form_heading")).toBeNull();
      // The owner path returns before the kept star is consumed.
      expect(sessionStorage.getItem("review_draft_stars_p-1")).toBe("5");
    } finally {
      localStorage.removeItem("contacted_p-1");
    }
  });

  it("storage blocked: tapping a star does not throw and the row still renders", async () => {
    authState.user = null;
    mockReviews([]);
    const blocked = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    const getSpy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
    const setSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
    try {
      render(<ReviewsSection producerId="p-1" />);
      const star = await screen.findByTestId("reviews-star-2");
      expect(() => fireEvent.click(star)).not.toThrow();
      expect(screen.getByTestId("reviews-invite-stars").getAttribute("dir")).toBe("ltr");
    } finally {
      getSpy.mockRestore();
      setSpy.mockRestore();
    }
  });

  it("logged-in, not gated, reviews exist: the contact card sits UNDER the reviews; stars go to the contact card", async () => {
    authState.user = { id: "u-9", producer_id: null };
    mockReviews([noReply]);
    const card = document.createElement("div");
    card.setAttribute("data-testid", "contact-card");
    card.scrollIntoView = vi.fn();
    document.body.appendChild(card);
    try {
      render(<ReviewsSection producerId="p-1" />);
      const body = await screen.findByText("טעים");
      const hint = screen.getByTestId("reviews-write-hint");
      expect(hint.dataset.mode).toBe("contact");
      expect(following(body, hint)).toBe(true);
      expect(within(hint).getByTestId("reviews-star-1").tagName).toBe("BUTTON");
      fireEvent.click(within(hint).getByTestId("reviews-star-3"));
      expect(sessionStorage.getItem("review_draft_stars_p-1")).toBe("3");
      expect(card.scrollIntoView).toHaveBeenCalledTimes(1);
    } finally {
      card.remove();
    }
  });

  it("owner: no write hint at all", async () => {
    authState.user = { id: "u-o", producer_id: "p-1" };
    mockReviews([noReply]);
    render(<ReviewsSection producerId="p-1" isOwner />);
    await screen.findByText("טעים");
    expect(screen.queryByTestId("reviews-write-hint")).toBeNull();
  });

  it("show more is a full-width button", async () => {
    const many = Array.from({ length: 4 }, (_, i) => ({ ...noReply, id: `r${i}` }));
    apiMock.get.mockResolvedValue({ data: { reviews: many, total: 4, page: 1, pages: 1 } });
    render(<ReviewsSection producerId="p-1" />);
    const more = await screen.findByRole("button", { name: /show_all/ });
    expect(more.className).toContain("w-full");
  });
});

describe("ReviewsSection — loading state (MEH-2606)", () => {
  it("while the list loads: review-row skeleton under role=status, label sr-only, no visible text line", async () => {
    apiMock.get.mockReturnValue(new Promise(() => {})); // never resolves
    render(<ReviewsSection producerId="p-1" isOwner={false} reviewCount={2} />);
    const status = await screen.findByRole("status");
    expect(status).toHaveAttribute("aria-busy", "true");
    expect(status.querySelector(".sr-only")).toHaveTextContent("loading");
    expect(status.querySelectorAll('[aria-hidden="true"]')).toHaveLength(2);
    // the old loading line was a visible <p>; nothing outside the sr-only span reads "loading"
    expect(screen.getAllByText("loading").every((el) => el.classList.contains("sr-only"))).toBe(true);
  });

  // MEH-3819: the section mounts with the page, so its loading rows stand in
  // for the list in place — as many rows as the list will open with.
  it("loading rows match the list it opens with: 2 for many reviews, none for zero", async () => {
    apiMock.get.mockReturnValue(new Promise(() => {})); // never resolves
    const { unmount } = render(<ReviewsSection producerId="p-1" isOwner={false} reviewCount={7} />);
    const status = await screen.findByRole("status");
    expect(status.querySelectorAll('[aria-hidden="true"]')).toHaveLength(2);
    unmount();
    render(<ReviewsSection producerId="p-1" isOwner={false} reviewCount={0} />);
    // Zero reviews: no loading rows that would shrink to the one quiet line.
    expect(screen.queryByRole("status")).toBeNull();
  });

  // MEH-3871: the «הצג עוד» row is held while the list loads only when more
  // reviews are coming than the list opens with — so its arrival moves nothing.
  it("show-more slot while loading: held for 3+ reviews, absent for 2 or fewer", async () => {
    apiMock.get.mockReturnValue(new Promise(() => {})); // never resolves
    const { unmount } = render(<ReviewsSection producerId="p-1" isOwner={false} reviewCount={3} />);
    await screen.findByRole("status");
    expect(screen.getByTestId("reviews-show-more-slot")).toHaveAttribute("aria-hidden", "true");
    unmount();
    render(<ReviewsSection producerId="p-1" isOwner={false} reviewCount={2} />);
    await screen.findByRole("status");
    expect(screen.queryByTestId("reviews-show-more-slot")).toBeNull();
  });
});

// MEH-3836: a business with reviews reads page 1 with the page, joined to the
// header quote's read; a business with none still waits for the scroll.
describe("ReviewsSection — when page 1 is read (MEH-3836)", () => {
  const neverInView = class {
    observe() {}
    disconnect() {}
  };

  it("reviews → read at mount without the scroll, in one request shared with the header quote", async () => {
    global.IntersectionObserver = neverInView;
    apiMock.get.mockResolvedValue({ data: { reviews: [], total: 2, pages: 1 } });
    render(
      <>
        <ReviewExcerpt producerId="p-1" reviewsCount={2} />
        <ReviewsSection producerId="p-1" isOwner={false} reviewCount={2} />
      </>,
    );
    // The list's loading rows give way without the section ever being in view.
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    const pageOne = apiMock.get.mock.calls.filter(([url, cfg]) => url === "/producers/p-1/reviews" && cfg?.params?.page === 1);
    expect(pageOne).toHaveLength(1);
  });

  it("no reviews → no read until the section is in view", async () => {
    global.IntersectionObserver = neverInView;
    apiMock.get.mockResolvedValue({ data: { reviews: [], total: 0, pages: 1 } });
    render(<ReviewsSection producerId="p-1" isOwner={false} reviewCount={0} />);
    await act(async () => {});
    expect(apiMock.get).not.toHaveBeenCalled();
  });

  it("no reviews at mount, then a first one posted → still no read (the new row is not swapped for loading rows)", async () => {
    global.IntersectionObserver = neverInView;
    apiMock.get.mockResolvedValue({ data: { reviews: [], total: 0, pages: 1 } });
    const { rerender } = render(<ReviewsSection producerId="p-1" isOwner={false} reviewCount={0} />);
    await act(async () => {});
    rerender(<ReviewsSection producerId="p-1" isOwner={false} reviewCount={1} />);
    await act(async () => {});
    expect(apiMock.get).not.toHaveBeenCalled();
  });
});

// MEH-2705: the surname initial is the first LETTER of the surname, never a
// bracket or other punctuation. «לקוחת בדיקות (QA)» rendered «לקוחת (.» on
// staging (5/11).
describe("ReviewsSection — author initial (MEH-2705)", () => {
  async function renderedName(user_name) {
    mockReviews([
      {
        id: "rev-n", user_name, stars: 5, body: "מעולה מאוד",
        created_at: "2026-07-01T11:00:00", reply: null, reply_at: null,
      },
    ]);
    render(<ReviewsSection producerId="p-1" isOwner={false} />);
    const initial = await screen.findByTestId("review-initial");
    return initial.nextElementSibling.querySelector("p").textContent;
  }

  it("a surname in brackets takes its first letter, not the bracket", async () => {
    const text = await renderedName("לקוחת בדיקות (QA)");
    expect(text).toContain("לקוחת Q.");
    expect(text).not.toContain("(.");
  });

  it("a plain two-word name is unchanged: first name + surname initial", async () => {
    const text = await renderedName("דנה כהן");
    expect(text).toContain("דנה כ.");
  });

  it("a trailing word with no letter at all is skipped (no «-.»)", async () => {
    const text = await renderedName("דנה כהן -");
    expect(text).toContain("דנה כ.");
    expect(text).not.toContain("-.");
  });
});

// MEH-2705: the header + sticky bar read producer.reviews_count from the
// server render, so a new review left them one behind. ReviewsSection now
// reports its live total upward.
describe("ReviewsSection — live total reported upward (MEH-2705)", () => {
  it("reports the fetched total, then total+1 after a first review", async () => {
    authState.user = { id: "u-new", producer_id: null };
    try { localStorage.setItem("wa_clicked_p-1", "1"); } catch {}
    mockReviews([withReply, noReply, { ...noReply, id: "rev-3" }]);
    apiMock.post.mockResolvedValue({
      data: { id: "rev-new", user_name: "חדש", stars: 5, body: "מעולה מאוד מאוד", created_at: "2026-07-03T10:00:00", reply: null },
    });
    const onTotalChange = vi.fn();
    render(<ReviewsSection producerId="p-1" reviewCount={3} onTotalChange={onTotalChange} />);
    await screen.findByText("תודה רבה על המילים החמות!");
    expect(onTotalChange).toHaveBeenLastCalledWith(3);
    fireEvent.click(screen.getByTestId("reviews-star-5"));
    fireEvent.click(screen.getAllByRole("button", { name: "star_aria" })[4]);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "מעולה מאוד מאוד" } });
    fireEvent.submit(screen.getByRole("textbox").closest("form"));
    await waitFor(() => expect(onTotalChange).toHaveBeenLastCalledWith(4));
    try { localStorage.removeItem("wa_clicked_p-1"); } catch {}
  });
});

// MEH-3221 (B10): the public payload has no user_id; `is_mine` says which
// review is the viewer's own. An edit replaces that row and leaves the total.
describe("ReviewsSection — own review found by is_mine (MEH-3221)", () => {
  it("editing my review replaces my row only; the total stays", async () => {
    authState.user = { id: "u-me", producer_id: null };
    try { localStorage.setItem("wa_clicked_p-1", "1"); } catch {}
    const mine = { ...noReply, id: "rev-mine", user_name: "אני מ.", body: "גרסה ראשונה של הביקורת", is_mine: true };
    mockReviews([withReply, mine]);
    apiMock.post.mockResolvedValue({
      data: { ...mine, stars: 5, body: "גרסה שנייה של הביקורת" },
    });
    const onTotalChange = vi.fn();
    render(<ReviewsSection producerId="p-1" reviewCount={2} onTotalChange={onTotalChange} />);
    await screen.findByText("תודה רבה על המילים החמות!");
    expect(onTotalChange).toHaveBeenLastCalledWith(2);
    fireEvent.click(screen.getByTestId("reviews-star-5"));
    // Pre-filled from the row flagged is_mine.
    expect(screen.getByRole("textbox").value).toBe("גרסה ראשונה של הביקורת");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "גרסה שנייה של הביקורת" } });
    fireEvent.submit(screen.getByRole("textbox").closest("form"));
    await screen.findByText("גרסה שנייה של הביקורת");
    expect(screen.queryByText("גרסה ראשונה של הביקורת")).not.toBeInTheDocument();
    expect(screen.getByText("תודה רבה על המילים החמות!")).toBeInTheDocument();
    expect(onTotalChange).toHaveBeenLastCalledWith(2);
    authState.user = null;
    try { localStorage.removeItem("wa_clicked_p-1"); } catch {}
  });
});

describe("ReviewsSection — the initial on a seed tint (MEH-2833 board 4)", () => {
  // Same recipe as the component: seed colour mixed into the page cream.
  const CREAM = [0xf5, 0xf0, 0xe8];
  const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const mix = (h, a) => hexRgb(h).map((v, i) => Math.round(v * a + CREAM[i] * (1 - a)));
  const lum = (c) => {
    const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

  it("tint = the reviewer's seed at ~24% over cream, ring at ~55%, letter in text ink", async () => {
    const { seedColorFor } = await import("@/lib/brand-seeds");
    mockReviews([{ id: "rev-s", user_name: "רונית כ.", stars: 5, body: "טעים", created_at: "2026-07-01T11:00:00", reply: null, reply_at: null }]);
    render(<ReviewsSection producerId="p-1" isOwner={false} />);
    const initial = await screen.findByTestId("review-initial");
    const seed = seedColorFor("rev-s");
    expect(initial.getAttribute("data-seed")).toBe(seed.name);
    expect(initial.style.background).toBe(`rgb(${mix(seed.fill, 0.24).join(", ")})`);
    expect(initial.style.boxShadow).toContain(`rgb(${mix(seed.fill, 0.55).join(", ")})`);
    // Inline, not `text-text`: that class turns cream at night, on a circle that stays pale (1.2:1).
    expect(initial.style.color).toBe("rgb(28, 26, 23)");
    expect(initial.className).not.toContain("bg-green-50");
  });

  it("every seed's RENDERED tint keeps the letter ≥ 4.5:1 (text ink #1C1A17)", async () => {
    // Reads the background the component actually painted — not a copy of
    // its recipe — for one reviewer per pickable seed.
    const { SEEDS_LIGHT, seedColorFor } = await import("@/lib/brand-seeds");
    const pickable = SEEDS_LIGHT.filter((s) => s.name !== "sand").map((s) => s.name);
    expect(pickable).toHaveLength(4);
    const idFor = {};
    for (let i = 0; Object.keys(idFor).length < pickable.length && i < 500; i += 1) {
      const name = seedColorFor(`rev-${i}`).name;
      if (!(name in idFor)) idFor[name] = `rev-${i}`;
    }
    expect(Object.keys(idFor).sort()).toEqual([...pickable].sort());
    // One render per seed: the list shows 3 reviews before «more».
    for (const name of pickable) {
      mockReviews([{ id: idFor[name], user_name: "רונית כ.", stars: 5, body: "טעים", created_at: "2026-07-01T11:00:00", reply: null, reply_at: null }]);
      const { unmount } = render(<ReviewsSection producerId="p-1" isOwner={false} />);
      const el = await screen.findByTestId("review-initial");
      expect(el.getAttribute("data-seed")).toBe(name);
      const bg = el.style.background.match(/\d+/g).map(Number);
      expect(bg).toHaveLength(3);
      expect(ratio(hexRgb("#1C1A17"), bg), name).toBeGreaterThanOrEqual(4.5);
      unmount();
    }
  });

  it("MEH-3221: two reviewers with the same short name get their own seed (keyed by review id)", async () => {
    mockReviews([
      { ...noReply, id: "rev-0", user_name: "דנה כ." },
      { ...noReply, id: "rev-3", user_name: "דנה כ." },
    ]);
    const { seedColorFor } = await import("@/lib/brand-seeds");
    expect(seedColorFor("rev-0").name).not.toBe(seedColorFor("rev-3").name);
    render(<ReviewsSection producerId="p-1" isOwner={false} />);
    await waitFor(() => expect(screen.getAllByTestId("review-initial")).toHaveLength(2));
    const seeds = screen.getAllByTestId("review-initial").map((el) => el.getAttribute("data-seed"));
    expect(seeds).toEqual([seedColorFor("rev-0").name, seedColorFor("rev-3").name]);
  });

  it("the same reviewer always gets the same seed; two different ones can differ", async () => {
    const { seedColorFor } = await import("@/lib/brand-seeds");
    expect(seedColorFor("u-77")).toBe(seedColorFor("u-77"));
    const names = new Set(["u-1", "u-2", "u-3", "u-4", "u-5", "u-6", "u-7", "u-8"].map((id) => seedColorFor(id).name));
    expect(names.size).toBeGreaterThan(1);
  });
});

// MEH-1337 — Google-style distribution: the summary (number · stars · count)
// beside five bars, from 5 visible reviews. Counts come from the server
// (`rating_counts`, every page), never from the 10 reviews on screen.
describe("ReviewsSection — rating distribution (MEH-1337)", () => {
  const counts = (o) => ({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, ...o });
  const asStr = (o) => Object.fromEntries(Object.entries(counts(o)).map(([k, v]) => [String(k), v]));
  function mockPage(total, rating_counts) {
    apiMock.get.mockResolvedValue({ data: { reviews: [], total, page: 1, pages: 1, rating_counts } });
  }

  it("4 reviews → the one-line summary alone, no bars", async () => {
    mockPage(4, asStr({ 5: 3, 4: 1 }));
    render(<ReviewsSection producerId="p-1" avgRating={4.8} reviewCount={4} />);
    await screen.findByTestId("reviews-summary");
    await waitFor(() => expect(apiMock.get).toHaveBeenCalled());
    expect(screen.queryByTestId("rating-distribution")).not.toBeInTheDocument();
  });

  it("5 reviews → five bars, 5★ first, each with its count; the summary stays", async () => {
    mockPage(5, asStr({ 5: 3, 4: 1, 2: 1 }));
    render(<ReviewsSection producerId="p-1" avgRating={4.2} reviewCount={5} />);
    const dist = await screen.findByTestId("rating-distribution");
    const rows = within(dist).getAllByRole("listitem");
    expect(rows.map((r) => r.getAttribute("data-star"))).toEqual(["5", "4", "3", "2", "1"]);
    expect(rows.map((r) => within(r).getByTestId("rating-bar-count").textContent)).toEqual(["3", "1", "0", "1", "0"]);
    // the summary is still the same block, beside the bars
    const summary = screen.getByTestId("reviews-summary");
    expect(summary).toContainElement(dist);
    expect(summary).toContainElement(screen.getByText("4.2"));
  });

  it("bar width is that star's share of all visible reviews; a star with none is an empty bar", async () => {
    mockPage(5, asStr({ 5: 3, 4: 1, 2: 1 }));
    render(<ReviewsSection producerId="p-1" avgRating={4.2} reviewCount={5} />);
    const dist = await screen.findByTestId("rating-distribution");
    const fill = (n) => within(dist).getByTestId(`rating-bar-fill-${n}`).style.width;
    expect(fill(5)).toBe("60%");
    expect(fill(4)).toBe("20%");
    expect(fill(3)).toBe("0%");
  });

  it("counts cover every page: 12 reviews with only 10 on screen still read 12 in the bars", async () => {
    apiMock.get.mockResolvedValue({
      data: { reviews: [withReply, noReply], total: 12, page: 1, pages: 2, rating_counts: asStr({ 5: 7, 4: 3, 2: 2 }) },
    });
    render(<ReviewsSection producerId="p-1" avgRating={4.3} reviewCount={12} />);
    const dist = await screen.findByTestId("rating-distribution");
    const nums = within(dist).getAllByTestId("rating-bar-count").map((n) => Number(n.textContent));
    expect(nums.reduce((a, b) => a + b, 0)).toBe(12);
  });

  it("an older API without rating_counts → the one-line summary, no bars", async () => {
    mockPage(12, undefined);
    render(<ReviewsSection producerId="p-1" avgRating={4.3} reviewCount={12} />);
    await screen.findByTestId("reviews-summary");
    await waitFor(() => expect(apiMock.get).toHaveBeenCalled());
    expect(screen.queryByTestId("rating-distribution")).not.toBeInTheDocument();
  });

  it("a new 5th review moves the bars with the total: five counts still sum to 5", async () => {
    authState.user = { id: "u-new", producer_id: null };
    try { localStorage.setItem("wa_clicked_p-1", "1"); } catch {}
    apiMock.get.mockResolvedValue({
      data: { reviews: [withReply, noReply], total: 4, page: 1, pages: 1, rating_counts: asStr({ 5: 2, 4: 2 }) },
    });
    apiMock.post.mockResolvedValue({
      data: { id: "rev-new", user_name: "חדש", stars: 3, body: "טוב מאוד מאוד", created_at: "2026-07-03T10:00:00", reply: null },
    });
    render(<ReviewsSection producerId="p-1" avgRating={4.4} reviewCount={4} />);
    await screen.findByText("תודה רבה על המילים החמות!");
    expect(screen.queryByTestId("rating-distribution")).not.toBeInTheDocument();
    fireEvent.click(await screen.findByTestId("reviews-star-3"));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "טוב מאוד מאוד" } });
    fireEvent.submit(screen.getByRole("textbox").closest("form"));
    const dist = await screen.findByTestId("rating-distribution");
    const nums = within(dist).getAllByTestId("rating-bar-count").map((n) => Number(n.textContent));
    expect(nums).toEqual([2, 2, 1, 0, 0]);
    authState.user = null;
    try { localStorage.removeItem("wa_clicked_p-1"); } catch {}
  });

  it("shiftRatingCounts: an edit moves one count, a new review adds one", async () => {
    const { shiftRatingCounts } = await import("@/components/ReviewsSection");
    expect(shiftRatingCounts(asStr({ 5: 2, 4: 1 }), 5, 3)).toEqual(asStr({ 5: 1, 4: 1, 3: 1 }));
    expect(shiftRatingCounts(asStr({ 5: 2 }), undefined, 4)).toEqual(asStr({ 5: 2, 4: 1 }));
  });

  it("each bar row has an accessible name built from existing copy (stars · count)", async () => {
    mockPage(5, asStr({ 5: 5 }));
    render(<ReviewsSection producerId="p-1" avgRating={5} reviewCount={5} />);
    const dist = await screen.findByTestId("rating-distribution");
    const first = within(dist).getAllByRole("listitem")[0];
    expect(first.getAttribute("aria-label")).toBe("star_aria · summary_count");
  });
});

// MEH-3053 (Sapir, 13/11): at zero reviews the invite row is the FIRST thing in
// the section, so its own top margin + hairline (meant to separate it from the
// reviews above) framed an empty band under the products list. Asserted per
// cell: 0 × (guest, contact, write row, open form) drop it; 1+ keeps it.
describe("ReviewsSection — no empty band above the invite row at zero reviews (MEH-3053)", () => {
  const RULE = /\bborder-t\b/;
  const GAP = /\bmt-8\b/;
  const one = [
    {
      id: "rev-1", user_name: "לקוח", stars: 4, body: "טעים",
      created_at: "2026-07-01T11:00:00", reply: null, reply_at: null,
    },
  ];

  beforeEach(() => localStorage.clear());

  it("0 reviews, guest: the login row has no hairline and no top gap", async () => {
    mockReviews([]);
    render(<ReviewsSection producerId="p-1" isOwner={false} />);
    const row = await screen.findByTestId("reviews-write-hint");
    expect(row.className).not.toMatch(RULE);
    expect(row.className).not.toMatch(GAP);
  });

  // MEH-3819: the section mounts with the page, before /reviews answers. At
  // zero reviews the invite row is drawn in its final form at once, so the
  // read's answer does not move it.
  it("0 reviews, guest, read still pending: the row already has no hairline and no top gap", () => {
    apiMock.get.mockImplementation(() => new Promise(() => {}));
    render(<ReviewsSection producerId="p-1" isOwner={false} />);
    const row = screen.getByTestId("reviews-write-hint");
    expect(row.className).not.toMatch(RULE);
    expect(row.className).not.toMatch(GAP);
  });

  it("0 reviews, signed in, not contacted: the contact row has no hairline and no top gap", async () => {
    authState.user = { id: "u-9", producer_id: null };
    mockReviews([]);
    render(<ReviewsSection producerId="p-1" isOwner={false} />);
    const row = await screen.findByTestId("reviews-write-hint");
    expect(row.dataset.mode).toBe("contact");
    expect(row.className).not.toMatch(RULE);
    expect(row.className).not.toMatch(GAP);
  });

  it("0 reviews, may write: the write row and the opened form have no hairline and no top gap", async () => {
    authState.user = { id: "u-9", producer_id: null };
    localStorage.setItem("wa_clicked_p-3053", "1");
    mockReviews([]);
    render(<ReviewsSection producerId="p-3053" isOwner={false} />);
    const row = await screen.findByTestId("reviews-write-row");
    expect(row.className).not.toMatch(RULE);
    expect(row.className).not.toMatch(GAP);
    fireEvent.click(screen.getByTestId("reviews-star-4"));
    const form = await screen.findByTestId("reviews-form");
    expect(form.className).not.toMatch(RULE);
    expect(form.className).not.toMatch(GAP);
  });

  it("1 review, guest: the login row keeps its hairline and top gap under the list", async () => {
    mockReviews(one);
    render(<ReviewsSection producerId="p-1" isOwner={false} />);
    const row = await screen.findByTestId("reviews-write-hint");
    expect(row.className).toMatch(RULE);
    expect(row.className).toMatch(GAP);
  });

  it("1 review, may write: the opened form keeps its hairline and top gap", async () => {
    authState.user = { id: "u-9", producer_id: null };
    localStorage.setItem("wa_clicked_p-3053", "1");
    mockReviews(one);
    render(<ReviewsSection producerId="p-3053" isOwner={false} />);
    fireEvent.click(await screen.findByTestId("reviews-star-4"));
    const form = await screen.findByTestId("reviews-form");
    expect(form.className).toMatch(RULE);
    expect(form.className).toMatch(GAP);
  });
});

// MEH-3130 — a star the reader may not use yet says why, instead of jumping to
// /login (guest) or scrolling in silence (signed in, no contact yet).
describe("ReviewsSection — the star says why (MEH-3130)", () => {
  it("guest: a star opens the reviews login prompt in place; dismiss closes; a second tap reopens", async () => {
    authState.user = null;
    mockReviews([]);
    window.history.replaceState({}, "", "/p/meshek");
    render(<ReviewsSection producerId="p-1" />);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(await screen.findByTestId("reviews-star-3"));
    const dialog = await screen.findByRole("dialog");
    // The reviews' own title + message, not the save hearts' default title.
    expect(dialog).toHaveTextContent("login_prompt_title");
    expect(dialog).toHaveTextContent("login_prompt_message");
    expect(within(dialog).getByRole("heading").textContent).toBe("login_prompt_title");
    expect(sessionStorage.getItem("review_draft_stars_p-1")).toBe("3");
    expect(window.location.pathname).toBe("/p/meshek");
    fireEvent.click(within(dialog).getByText("dismiss_cta"));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByTestId("reviews-star-2"));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("signed in, not contacted: a star tap scrolls AND toasts why, once per burst", async () => {
    const { showToast } = await import("@/lib/toast");
    showToast.info.mockClear();
    authState.user = { id: "u-9", producer_id: null };
    mockReviews([]);
    render(<ReviewsSection producerId="p-1" />);
    fireEvent.click(await screen.findByTestId("reviews-star-2"));
    expect(showToast.info).toHaveBeenCalledTimes(1);
    expect(showToast.info).toHaveBeenCalledWith("contact_first_toast");
    expect(screen.queryByRole("dialog")).toBeNull();
    // A burst of taps does not stack copies of the same toast.
    fireEvent.click(screen.getByTestId("reviews-star-3"));
    fireEvent.click(screen.getByTestId("reviews-star-4"));
    expect(showToast.info).toHaveBeenCalledTimes(1);
  });
});

// MEH-3260: the ⋮ report menu is mounted per review card, and hidden on the
// signed-in author's own review. 0 / 1 / many reviews, one of them hers.
describe("ReviewsSection — report menu mount (MEH-3260)", () => {
  const mk = (i, userId) => ({ ...noReply, id: `rev-m${i}`, user_id: userId, body: `גוף ${i}` });

  it.each([
    [0, [], 0],
    [1, [mk(1, "u-9")], 1],
    [3, [mk(1, "u-me"), mk(2, "u-8"), mk(3, "u-9")], 2],
  ])("%i reviews → %#: one ⋮ per review not written by the viewer", async (_n, reviews, expected) => {
    authState.user = { id: "u-me" };
    mockReviews(reviews);
    render(<ReviewsSection producerId="p-1" isOwner={false} />);
    if (reviews.length) await screen.findByText(reviews[0].body);
    else await waitFor(() => expect(apiMock.get).toHaveBeenCalled());
    screen.queryAllByRole("button", { name: /show_all/ }).forEach((more) => fireEvent.click(more));
    expect(screen.queryAllByLabelText("menu_aria")).toHaveLength(expected);
  });
});

// MEH-4452: what the section shows in its first frame. Read in the browser,
// page 1 arrived after the paint: the one-line summary turned into the 96px
// block with the bars, and the loading rows were swapped for the real ones,
// moving everything below (spec 68, footer 1px after scroll anchoring).
describe("ReviewsSection — the first frame (MEH-4452)", () => {
  const counts = { 1: 0, 2: 0, 3: 1, 4: 2, 5: 3 };
  const page1 = { reviews: [withReply, noReply], total: 6, page: 1, pages: 1, rating_counts: counts };

  it("with the server's page 1: rows and bars are there before any read answers", () => {
    apiMock.get.mockReturnValue(new Promise(() => {})); // the browser's read never answers
    render(<ReviewsSection producerId="p-1" avgRating={4.3} reviewCount={6} initialPage={page1} />);
    expect(screen.getByText("מוצרים מעולים")).toBeInTheDocument();
    expect(screen.getByText("טעים")).toBeInTheDocument();
    const dist = screen.getByTestId("rating-distribution");
    expect(dist.className).not.toContain("invisible");
    expect(within(dist).getAllByTestId("rating-bar-count").map((n) => n.textContent)).toEqual(["3", "2", "1", "0", "0"]);
  });

  it("the browser's read of page 1 updates the rows in place (is_mine reaches them)", async () => {
    authState.user = { id: "u-1", producer_id: null };
    apiMock.get.mockResolvedValue({
      data: { ...page1, reviews: [{ ...withReply, is_mine: true }, noReply] },
    });
    render(<ReviewsSection producerId="p-1" avgRating={4.3} reviewCount={6} initialPage={page1} />);
    await waitFor(() => expect(apiMock.get).toHaveBeenCalled());
    // The server's row took the browser's copy: her own review is known, so
    // the row under the list is the write row with her 5 stars, not «contact».
    await waitFor(() => expect(screen.getByTestId("reviews-star-5").getAttribute("aria-pressed")).toBe("true"));
    // one copy of each row, not the server's and the browser's side by side
    expect(screen.getAllByText("מוצרים מעולים")).toHaveLength(1);
    expect(screen.getAllByText("טעים")).toHaveLength(1);
    authState.user = null;
  });

  it("a row removed since the server read goes, a new one comes first", async () => {
    const newer = { ...noReply, id: "rev-9", body: "חדשה מהיום" };
    apiMock.get.mockResolvedValue({ data: { ...page1, reviews: [newer, noReply] } });
    render(<ReviewsSection producerId="p-1" avgRating={4.3} reviewCount={6} initialPage={page1} />);
    await screen.findByText("חדשה מהיום");
    await waitFor(() => expect(screen.queryByText("מוצרים מעולים")).toBeNull());
    const bodies = [screen.getByText("חדשה מהיום"), screen.getByText("טעים")];
    expect(bodies[0].compareDocumentPosition(bodies[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("without it, 5+ reviews hold the bars' place unseen while page 1 is read", () => {
    apiMock.get.mockReturnValue(new Promise(() => {}));
    render(<ReviewsSection producerId="p-1" avgRating={4.3} reviewCount={6} />);
    const dist = screen.getByTestId("rating-distribution");
    expect(dist.className).toContain("invisible");
    expect(dist.getAttribute("aria-hidden")).toBe("true");
    expect(within(dist).getAllByRole("listitem", { hidden: true })).toHaveLength(5);
  });
});

describe("ReviewsSection — review photos (MEH-3034)", () => {
  it("a review with photos shows one tile per photo; one without shows none", async () => {
    mockReviews([
      { ...withReply, photos: ["https://res.cloudinary.com/demo/image/upload/v1/a.jpg", "https://res.cloudinary.com/demo/image/upload/v1/b.jpg"] },
      { ...noReply, photos: [] },
    ]);
    render(<ReviewsSection producerId="p-1" isOwner={false} />);
    await screen.findByText("מוצרים מעולים");
    expect(screen.getAllByTestId("review-photo")).toHaveLength(2);
    expect(screen.getAllByTestId("review-photos")).toHaveLength(1);
  });
});

// MEH-4242: a surprise-bag buyer never pressed a contact button in this browser;
// the server's page 1 says her write would be accepted.
describe("ReviewsSection — the server says she may write (MEH-4242)", () => {
  beforeEach(() => {
    localStorage.removeItem("wa_clicked_p-1");
    localStorage.removeItem("contacted_p-1");
    sessionStorage.clear();
    showToast.info.mockClear();
    authState.user = { id: "u-1" };
  });
  const answer = (reviews, extra) =>
    apiMock.get.mockResolvedValue({
      data: { reviews, total: reviews.length, page: 1, pages: 1, ...extra },
    });

  it.each([
    ["0 reviews", []],
    ["1 review", [noReply]],
    ["many reviews", [withReply, noReply, { ...noReply, id: "rev-3" }, { ...noReply, id: "rev-4" }]],
  ])("%s: the write row, and a star opens the form with that rating", async (_name, reviews) => {
    answer(reviews, { can_write_first: true });
    render(<ReviewsSection producerId="p-1" reviewCount={reviews.length} />);
    const row = await screen.findByTestId("reviews-write-row");
    fireEvent.click(within(row).getByTestId("reviews-star-4"));
    const form = await screen.findByTestId("reviews-form");
    expect(within(form).getByTestId("reviews-star-4")).toHaveAttribute("aria-pressed", "true");
  });

  it.each([
    ["the server says no", { can_write_first: false }],
    ["an older API without the field", {}],
  ])("%s: the contact row stays", async (_name, extra) => {
    answer([noReply], extra);
    render(<ReviewsSection producerId="p-1" reviewCount={1} />);
    await screen.findByText("טעים");
    expect(screen.getByTestId("reviews-write-hint")).toHaveAttribute("data-mode", "contact");
    expect(screen.queryByTestId("reviews-write-row")).toBeNull();
  });

  it("the form says that a review and its photos are checked by an AI, above the photo button", async () => {
    answer([], { can_write_first: true });
    render(<ReviewsSection producerId="p-1" reviewCount={0} />);
    fireEvent.click(await screen.findByTestId("reviews-star-4"));
    const add = await screen.findByTestId("review-photo-add");
    expect(screen.getByTestId("reviews-form-notice").compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("a star tapped before the answer arrives is kept: the form opens with it", async () => {
    let resolve;
    apiMock.get.mockReturnValue(new Promise((r) => { resolve = r; }));
    render(<ReviewsSection producerId="p-1" reviewCount={0} />);
    fireEvent.click(screen.getByTestId("reviews-star-5"));
    await act(async () =>
      resolve({ data: { reviews: [], total: 0, page: 1, pages: 1, can_write_first: true } }),
    );
    const form = await screen.findByTestId("reviews-form");
    expect(within(form).getByTestId("reviews-star-5")).toHaveAttribute("aria-pressed", "true");
    expect(showToast.info).not.toHaveBeenCalled();
  });

  it.each([
    ["the server says no", (settle) => settle.resolve({ data: { reviews: [], total: 0, page: 1, pages: 1 } })],
    ["the read fails", (settle) => settle.reject(new Error("offline"))],
  ])("a star tapped before the answer, then %s: contact first, said once", async (_name, end) => {
    const settle = {};
    apiMock.get.mockReturnValue(new Promise((resolve, reject) => Object.assign(settle, { resolve, reject })));
    render(<ReviewsSection producerId="p-1" reviewCount={1} />);
    fireEvent.click(screen.getByTestId("reviews-star-5"));
    expect(showToast.info).not.toHaveBeenCalled();
    await act(async () => end(settle));
    await waitFor(() => expect(showToast.info).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId("reviews-form")).toBeNull();
  });

  it("the answer belongs to one account: another one signing in here does not inherit it", async () => {
    answer([noReply], { can_write_first: true });
    const { rerender } = render(<ReviewsSection producerId="p-1" reviewCount={1} />);
    await screen.findByTestId("reviews-write-row");
    authState.user = null;
    rerender(<ReviewsSection producerId="p-1" reviewCount={1} />);
    authState.user = { id: "u-2" };
    rerender(<ReviewsSection producerId="p-1" reviewCount={1} />);
    expect(screen.getByTestId("reviews-write-hint")).toHaveAttribute("data-mode", "contact");
  });

  it("the account that resolves after the read keeps the answer", async () => {
    authState.user = null;
    answer([noReply], { can_write_first: true });
    const { rerender } = render(<ReviewsSection producerId="p-1" reviewCount={1} />);
    await screen.findByText("טעים");
    authState.user = { id: "u-1" };
    rerender(<ReviewsSection producerId="p-1" reviewCount={1} />);
    expect(screen.getByTestId("reviews-write-row")).toBeInTheDocument();
  });

  it("the owner never gets the form, whatever the answer", async () => {
    authState.user = { id: "u-1", producer_id: "p-1" };
    answer([noReply], { can_write_first: true });
    render(<ReviewsSection producerId="p-1" reviewCount={1} isOwner />);
    await screen.findByText("טעים");
    expect(screen.queryByTestId("reviews-write-row")).toBeNull();
  });
});

// Sapir 23/12: two reviews, then «הצגת כל N הביקורות» shows every one of them,
// also when they come from the server in several pages.
describe("ReviewsSection — show all reads every page (MEH-4467)", () => {
  const TOTAL = 23;
  const row = (i) => ({ ...noReply, id: `rev-p${i}`, body: `ביקורת מספר ${i} כאן` });
  const all = Array.from({ length: TOTAL }, (_, i) => row(i + 1));
  const answer = (p) => ({ data: { reviews: all.slice((p - 1) * 10, p * 10), total: TOTAL, page: p, pages: 3 } });
  const shown = () => screen.queryAllByText(/^ביקורת מספר/).length;
  const button = () => screen.queryByRole("button", { name: /show_all/ });

  it("closed: 2; one tap: all 23, and the button is gone", async () => {
    apiMock.get.mockImplementation((_url, config) => Promise.resolve(answer(config?.params?.page ?? 1)));
    render(<ReviewsSection producerId="p-1" isOwner={false} reviewCount={TOTAL} />);
    await screen.findByText(row(1).body);
    expect(shown()).toBe(2);
    fireEvent.click(button());
    await waitFor(() => expect(shown()).toBe(TOTAL));
    await waitFor(() => expect(button()).toBeNull());
  });

  it("Back to the page after it: every review stays, in order, with no button", async () => {
    apiMock.get.mockImplementation((_url, config) => Promise.resolve(answer(config?.params?.page ?? 1)));
    const page = (mode) => (
      <Activity mode={mode}>
        <ReviewsSection producerId="p-1" isOwner={false} reviewCount={TOTAL} />
      </Activity>
    );
    const { rerender } = render(page("visible"));
    await screen.findByText(row(1).body);
    fireEvent.click(button());
    await waitFor(() => expect(shown()).toBe(TOTAL));
    rerender(page("hidden"));
    const reads = apiMock.get.mock.calls.length;
    rerender(page("visible"));
    await waitFor(() => expect(apiMock.get.mock.calls.length).toBeGreaterThan(reads));
    await act(async () => { await Promise.all(apiMock.get.mock.results.map((r) => r.value)); });
    expect(screen.queryAllByText(/^ביקורת מספר/).map((el) => el.textContent)).toEqual(all.map((r) => r.body));
    expect(button()).toBeNull();
  });

  it("from the keyboard, focus goes on to the first review that was hidden", async () => {
    apiMock.get.mockImplementation((_url, config) => Promise.resolve(answer(config?.params?.page ?? 1)));
    render(<ReviewsSection producerId="p-1" isOwner={false} reviewCount={TOTAL} />);
    await screen.findByText(row(1).body);
    fireEvent.click(button(), { detail: 0 });
    await waitFor(() => expect(screen.getAllByTestId("review-item")[2]).toHaveFocus());
  });

  it("a page that fails shows «try again» in the button's place, and it brings the rest", async () => {
    let failing = true;
    apiMock.get.mockImplementation((_url, config) => {
      const p = config?.params?.page ?? 1;
      return p === 2 && failing ? Promise.reject(new Error("network")) : Promise.resolve(answer(p));
    });
    render(<ReviewsSection producerId="p-1" isOwner={false} reviewCount={TOTAL} />);
    await screen.findByText(row(1).body);
    fireEvent.click(button());
    await waitFor(() => expect(shown()).toBe(10));
    const retry = await screen.findByTestId("reviews-more-error-retry");
    expect(button()).toBeNull();
    failing = false;
    fireEvent.click(retry);
    await waitFor(() => expect(shown()).toBe(TOTAL));
  });

  it.each([1, 2])("%i reviews: no button", async (n) => {
    mockReviews(all.slice(0, n));
    render(<ReviewsSection producerId="p-1" isOwner={false} reviewCount={n} />);
    await screen.findByText(row(1).body);
    expect(shown()).toBe(n);
    expect(button()).toBeNull();
  });
});

// The pale outline is nearly the page's own colour, so the empty side of a 4.7
// star vanished and the star looked cut off.
describe("StarRow — the outline of a partly filled star", () => {
  const outlines = (value) =>
    render(<StarRow value={value} ariaLabel="stars" />).getAllByTestId("icon-star")
      .filter((star) => star.getAttribute("weight") === "regular")
      .map((star) => star.getAttribute("color"));

  it("is gold on a partly filled star and pale on an empty one", () => {
    expect(outlines(3.7)).toEqual([COLOR.accent, COLOR.accent, COLOR.accent, COLOR.accent, COLOR.border]);
  });
});
