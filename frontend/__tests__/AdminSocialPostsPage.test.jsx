/**
 * MEH-3327 — /admin/social-posts reads GET /admin/social-posts?view=… and
 * records an outcome with POST /admin/social-posts/{id}/outcome.
 *
 * Cells (count × the outcome form, open/closed):
 *   0 rows                 → the empty line for the tab
 *   1 queued, form closed  → caption, @handle, the three actions
 *   1 queued, form open    → «סימון: עלה» shows via + link; saving posts them and
 *                            the row leaves the waiting list
 *   many, history tab      → statuses read in Hebrew, no actions, link to post
 * Approve (Sapir 16/12): not approved → «אישור לפרסום» posts /approve and the
 * row reads «אושר. יעלה לבד בשעה שלו.»; already approved → the line, no button;
 * approved while the publisher is off → «...כבוי...», never «יעלה»;
 * a refused approve says why and keeps the button.
 * Story (MEH-4467): drawn → shown and sent with the approval; the photo failed →
 * says only the post goes up, with a retry; no handle → «בלי סטורי», nothing
 * drawn; approved → the saved picture, or «אושר בלי סטורי»; «עיצוב אחר» → the
 * next design; two days in a row → two designs.
 * Plus: «לא לפרסם» posts {status: skipped}; a 409 shows the server's reason
 * and drops the row; a failed load shows an error, not «no posts»; a deleted business reads «בית עסק שנמחק». Real he.json.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import Page from "@/app/[locale]/admin/social-posts/page";
import { shownText } from "./helpers/shown-text";

const apiMock = vi.hoisted(() => ({ lists: {}, get: vi.fn(), post: vi.fn() }));
const drawMock = vi.hoisted(() => vi.fn());
vi.mock("@/components/admin/tagged-story-draw", () => ({ drawTaggedStory: drawMock }));
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("@/lib/api", () => ({
  UPLOAD_TIMEOUT_MS: 120000,
  default: {
    get: (url, opts) => {
      apiMock.get(url, opts);
      if (apiMock.failLoad) return Promise.reject(new Error("down"));
      return Promise.resolve({ data: apiMock.lists[opts?.params?.view] || [] });
    },
    post: (...args) => apiMock.post(...args),
  },
}));
vi.mock("@/lib/toast", () => ({ showToast: toastMock }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const STORY = "data:image/jpeg;base64,U1RPUlk=";

const post = (over = {}) => ({
  id: "p1",
  status: "queued",
  scheduled_for: "2026-12-11T10:00:00+00:00",
  image_url: "https://res.cloudinary.com/x/image/upload/c_fill/v1/a.jpg",
  caption: "בית עסק חדש במהמקור: משק הגליל, כרמיאל\n#מהמקור",
  consent_at: "2026-12-09T08:00:00+00:00",
  collaborator: "galil.farm",
  producer_id: "b1",
  producer_name: "משק הגליל",
  producer_slug: "galil",
  producer_status: "approved",
  producer_city: "כרמיאל",
  producer_categories: ["ירקות"],
  ...over,
});

const renderPage = () =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <Page />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  apiMock.get.mockClear();
  apiMock.post.mockReset();
  toastMock.error.mockClear();
  apiMock.lists = {};
  apiMock.failLoad = false;
  drawMock.mockReset().mockResolvedValue(true);
  HTMLCanvasElement.prototype.toDataURL = () => STORY;
});

/** Approve waits for the story to be drawn. */
const clickApprove = async (row) => {
  const button = within(row).getByRole("button", { name: he.admin.social_posts.actions.approve });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
};

describe("the story of a post", () => {
  const s = he.admin.social_posts.story;
  const openRow = async (over) => {
    apiMock.lists.open = [post(over)];
    renderPage();
    return screen.findByTestId("social-post-row");
  };

  it("is drawn from the row, with the handle to tag, and shown before the approval", async () => {
    const row = await openRow();
    expect(await within(row).findByRole("img", { name: "הסטורי על משק הגליל" })).toHaveAttribute("src", STORY);
    expect(drawMock.mock.calls[0][1]).toEqual({
      photoUrl: post().image_url,
      name: "משק הגליל",
      city: "כרמיאל",
      categories: ["ירקות"],
      handle: "galil.farm",
      kicker: he.story.canvas.kicker,
    });
  });

  it("«עיצוב אחר» draws the next design, and posts a day apart start with different ones", async () => {
    const row = await openRow();
    await within(row).findByTestId("post-story-image");
    const first = drawMock.mock.calls[0][2];
    fireEvent.click(within(row).getByRole("button", { name: s.other_design }));
    await waitFor(() => expect(drawMock).toHaveBeenCalledTimes(2));
    expect(drawMock.mock.calls[1][2]).toBe(first + 1);

    drawMock.mockClear();
    apiMock.lists.done = [post({ id: "p2", scheduled_for: "2026-12-12T10:00:00+00:00" })];
    fireEvent.click(screen.getByRole("tab", { name: he.admin.social_posts.tabs.done }));
    await waitFor(() => expect(drawMock).toHaveBeenCalled());
    expect(drawMock.mock.calls[0][2]).toBe(first + 1);
  });

  it("a drawing that failed says only the post goes up, and can be tried again", async () => {
    drawMock.mockResolvedValue(false);
    const row = await openRow();
    expect(await within(row).findByRole("alert")).toHaveTextContent(s.failed);
    apiMock.post.mockResolvedValue({ data: post({ approved_at: "2026-12-16T12:00:00+00:00", publisher_on: true }) });
    drawMock.mockResolvedValue(true);
    fireEvent.click(within(row).getByTestId("post-story-error-retry"));
    expect(await within(row).findByTestId("post-story-image")).toBeTruthy();
  });

  it("approving after a failed drawing sends no picture, and the row says so", async () => {
    drawMock.mockRejectedValue(new Error("no canvas"));
    const row = await openRow();
    await within(row).findByRole("alert");
    apiMock.post.mockResolvedValue({ data: post({ approved_at: "2026-12-16T12:00:00+00:00", publisher_on: true }) });
    await clickApprove(row);
    expect(apiMock.post).toHaveBeenCalledWith("/admin/social-posts/p1/approve", { story_image: null }, { timeout: 120000 });
    expect(await within(row).findByText(s.approved_without)).toBeTruthy();
  });

  it("no handle → no story, and nothing is drawn", async () => {
    const row = await openRow({ collaborator: null });
    expect(within(row).getByText(s.none)).toBeTruthy();
    expect(within(row).getByRole("button", { name: he.admin.social_posts.actions.approve })).toBeEnabled();
    expect(drawMock).not.toHaveBeenCalled();
  });

  it("approved → the saved picture, not a new drawing", async () => {
    const url = "https://res.cloudinary.com/x/image/upload/v1/mehamakor/social-stories/s1.jpg";
    const row = await openRow({ approved_at: "2026-12-16T09:00:00+00:00", publisher_on: true, story_image_url: url });
    expect(within(row).getByRole("link", { name: "הסטורי על משק הגליל" })).toHaveAttribute("href", url);
    expect(within(row).queryByRole("button", { name: s.other_design })).toBeNull();
    expect(drawMock).not.toHaveBeenCalled();
  });

  it("history says when the story went up too", async () => {
    apiMock.lists.done = [post({ status: "published", story_published_at: "2026-12-11T10:01:00+00:00" })];
    renderPage();
    fireEvent.click(await screen.findByRole("tab", { name: he.admin.social_posts.tabs.done }));
    expect(await screen.findByText(s.published)).toBeTruthy();
  });
});

describe("admin social posts", () => {
  it("the actions stand on lines of their own, not glued to the status", async () => {
    apiMock.lists = { open: [post()] };
    renderPage();
    const actions = await screen.findByTestId("social-post-actions");
    expect(within(actions).getByRole("button", { name: he.admin.social_posts.actions.approve })).toBeVisible();
    expect(actions.className).toContain("grid-cols-1");
    expect(within(actions).queryByText(he.admin.social_posts.status.queued)).toBeNull();
  });

  it("0 rows → the empty line", async () => {
    renderPage();
    expect(await screen.findByText(he.admin.social_posts.empty_open)).toBeTruthy();
    expect(apiMock.get).toHaveBeenCalledWith("/admin/social-posts", { params: { view: "open" } });
  });

  it("the chosen tab points at the list, and the list names its tab (axe aria-valid-attr-value)", async () => {
    renderPage();
    await screen.findByText(he.admin.social_posts.empty_open);
    const tab = screen.getByRole("tab", { selected: true });
    const panel = screen.getByRole("tabpanel");
    expect(tab.getAttribute("aria-controls")).toBe(panel.id);
    expect(panel.getAttribute("aria-labelledby")).toBe(tab.id);
  });

  it("1 queued, form closed → caption, handle and the three actions", async () => {
    apiMock.lists.open = [post()];
    renderPage();
    const row = await screen.findByTestId("social-post-row");
    expect(within(row).getByText("@galil.farm")).toBeTruthy();
    expect(within(row).getByText(/בית עסק חדש במהמקור: משק הגליל/)).toBeTruthy();
    const a = he.admin.social_posts.actions;
    for (const label of [a.published, a.failed, a.skipped]) {
      expect(within(row).getByRole("button", { name: label })).toBeTruthy();
    }
  });

  it("form open → published with via and link, and the row leaves", async () => {
    apiMock.lists.open = [post()];
    apiMock.post.mockResolvedValue({ data: post({ status: "published" }) });
    renderPage();
    const row = await screen.findByTestId("social-post-row");
    const s = he.admin.social_posts;
    fireEvent.click(within(row).getByRole("button", { name: s.actions.published }));
    fireEvent.change(within(row).getByLabelText(s.fields.via), { target: { value: "meta" } });
    fireEvent.change(within(row).getByLabelText(s.fields.post_url), {
      target: { value: " https://www.instagram.com/p/AbC/ " },
    });
    fireEvent.click(within(row).getByRole("button", { name: he.admin.common.save }));
    await waitFor(() =>
      expect(apiMock.post).toHaveBeenCalledWith("/admin/social-posts/p1/outcome", {
        status: "published",
        via: "meta",
        post_url: "https://www.instagram.com/p/AbC/",
      }),
    );
    expect(await screen.findByText(s.empty_open)).toBeTruthy();
  });

  it("«לא לפרסם» posts skipped; a 409 says why in the server's words and drops the row", async () => {
    apiMock.lists.open = [post()];
    apiMock.post.mockRejectedValue({
      response: {
        status: 409,
        data: { detail: { code: "social_post_not_queued", message: "x", params: {} } },
      },
    });
    renderPage();
    const row = await screen.findByTestId("social-post-row");
    fireEvent.click(within(row).getByRole("button", { name: he.admin.social_posts.actions.skipped }));
    await waitFor(() =>
      expect(apiMock.post).toHaveBeenCalledWith("/admin/social-posts/p1/outcome", { status: "skipped" }),
    );
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith(he.error.api.social_post_not_queued));
    expect(await screen.findByText(he.admin.social_posts.empty_open)).toBeTruthy();
  });

  it("a failed load says so, never «no posts»", async () => {
    apiMock.failLoad = true;
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent(he.admin.social_posts.load_error);
    expect(screen.queryByText(he.admin.social_posts.empty_open)).toBeNull();
  });

  it("many, history tab → Hebrew statuses, no actions, a link to the post", async () => {
    apiMock.lists.done = [
      post({ id: "d1", status: "published", published_via: "metricool", post_url: "https://www.instagram.com/p/X/" }),
      post({ id: "d2", status: "cancelled", producer_id: null, producer_name: null }),
      post({ id: "d3", status: "failed", error: "quota" }),
    ];
    renderPage();
    await screen.findByText(he.admin.social_posts.empty_open);
    fireEvent.click(screen.getByRole("tab", { name: he.admin.social_posts.tabs.done }));
    const rows = await screen.findAllByTestId("social-post-row");
    expect(rows).toHaveLength(3);
    const st = he.admin.social_posts.status;
    expect(within(rows[0]).getByText(st.published)).toBeTruthy();
    expect(within(rows[0]).getByRole("link", { name: he.admin.social_posts.view_post }).getAttribute("href")).toBe(
      "https://www.instagram.com/p/X/",
    );
    expect(within(rows[1]).getByText(st.cancelled)).toBeTruthy();
    expect(within(rows[1]).getByText(he.admin.social_posts.deleted_business)).toBeTruthy();
    expect(within(rows[2]).getByText("quota")).toBeTruthy();
    expect(screen.queryByRole("button", { name: he.admin.social_posts.actions.skipped })).toBeNull();
  });

  it("not approved → «אישור לפרסום» posts approve and the row turns approved", async () => {
    apiMock.lists.open = [post()];
    apiMock.post.mockResolvedValue({ data: post({ approved_at: "2026-12-16T12:00:00+00:00", publisher_on: true }) });
    renderPage();
    const row = await screen.findByTestId("social-post-row");
    expect(within(row).queryByTestId("social-post-approved")).toBeNull();
    await clickApprove(row);
    expect(await within(row).findByText(he.admin.social_posts.approved)).toBeTruthy();
    expect(apiMock.post).toHaveBeenCalledWith("/admin/social-posts/p1/approve", { story_image: STORY }, { timeout: 120000 });
    expect(within(row).queryByRole("button", { name: he.admin.social_posts.actions.approve })).toBeNull();
  });

  it("approved while the publisher is off → says it will not go out", async () => {
    apiMock.lists.open = [post({ approved_at: "2026-12-16T09:00:00+00:00", publisher_on: false })];
    renderPage();
    const row = await screen.findByTestId("social-post-row");
    expect(within(row).getByText(shownText(he.admin.social_posts.approved_off))).toBeTruthy();
    expect(within(row).queryByText(he.admin.social_posts.approved)).toBeNull();
  });

  it("already approved → the line, no approve button", async () => {
    apiMock.lists.open = [post({ approved_at: "2026-12-16T09:00:00+00:00", publisher_on: true })];
    renderPage();
    const row = await screen.findByTestId("social-post-row");
    expect(within(row).getByText(he.admin.social_posts.approved)).toBeTruthy();
    expect(within(row).queryByRole("button", { name: he.admin.social_posts.actions.approve })).toBeNull();
  });

  it("a refused approve shows the server's reason and keeps the button", async () => {
    apiMock.lists.open = [post()];
    apiMock.post.mockRejectedValue({ response: { status: 409, data: { detail: "הפוסט כבר לא בתור. רעננו את הרשימה" } } });
    renderPage();
    const row = await screen.findByTestId("social-post-row");
    await clickApprove(row);
    await waitFor(() => expect(toastMock.error).toHaveBeenCalled());
    expect(within(row).getByRole("button", { name: he.admin.social_posts.actions.approve })).toBeTruthy();
  });

  it("a published post whose Facebook half failed shows the note", async () => {
    apiMock.lists.done = [post({ id: "d1", status: "published", published_via: "meta", error: "פייסבוק: denied" })];
    renderPage();
    await screen.findByText(he.admin.social_posts.empty_open);
    fireEvent.click(screen.getByRole("tab", { name: he.admin.social_posts.tabs.done }));
    expect(await screen.findByText("פייסבוק: denied")).toBeTruthy();
  });

  it("the photo's link has a name", async () => {
    apiMock.lists.open = [post()];
    renderPage();
    const row = await screen.findByTestId("social-post-row");
    expect(within(row).getByRole("link", { name: he.admin.social_posts.columns.photo })).toHaveAttribute("target", "_blank");
  });
});
