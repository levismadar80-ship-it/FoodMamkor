/**
 * A failed read on an admin list is an error with «נסו שוב», never the empty
 * line: «אין הודעות שלא נמסרו» after a failed read looks like good news.
 * Each screen: the first read fails → the error and no empty line; the retry
 * answers with 0 rows → the empty line and no error. Real he.json.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import WhatsappFailures from "@/app/[locale]/admin/whatsapp-failures/page";
import AuditLog from "@/app/[locale]/admin/audit-log/page";
import NameChange from "@/app/[locale]/admin/name-change-requests/page";
import CategoryRequests from "@/app/[locale]/admin/category-requests/page";
import SocialPosts from "@/app/[locale]/admin/social-posts/page";

const mock = vi.hoisted(() => ({ down: true, empty: /** @type {any} */ ([]) }));
vi.mock("@/lib/api", () => ({
  default: {
    get: () => (mock.down ? Promise.reject(new Error("down")) : Promise.resolve({ data: mock.empty })),
  },
}));
vi.mock("@/lib/toast", () => ({ showToast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ children }) => <span>{children}</span> }));

const A = he.admin;
const SCREENS = [
  ["WhatsApp failures", WhatsappFailures, "whatsapp-failures-load-error", A.whatsapp_failures.load_error, A.whatsapp_failures.empty, []],
  ["audit log", AuditLog, "audit-log-load-error", A.audit_log.load_error, A.audit_log.empty, { items: [] }],
  ["name requests", NameChange, "name-change-load-error", A.name_change_requests.load_error, A.name_change_requests.empty, []],
  ["category requests", CategoryRequests, "category-requests-load-error", A.category_requests.load_error, A.category_requests.empty, []],
  ["social posts", SocialPosts, "social-posts-load-error", A.social_posts.load_error, A.social_posts.empty_open, []],
];

beforeEach(() => {
  mock.down = true;
});

describe("admin lists: a failed read is not an empty list", () => {
  it.each(SCREENS)("%s: the error first, then the retry reads again", async (_name, Page, testId, error, empty, answer) => {
    mock.empty = answer;
    render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <Page />
      </NextIntlClientProvider>,
    );
    expect(await screen.findByTestId(testId)).toHaveTextContent(error);
    expect(screen.queryByText(empty)).toBeNull();
    expect(screen.getAllByRole("alert")).toHaveLength(1);

    mock.down = false;
    fireEvent.click(screen.getByTestId(`${testId}-retry`));
    expect(await screen.findByText(empty)).toBeInTheDocument();
    expect(screen.queryByTestId(testId)).toBeNull();
  });

  it("WhatsApp failures: an answer that is not a list is a failed read, not a broken page", async () => {
    mock.down = false;
    mock.empty = {};
    render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <WhatsappFailures />
      </NextIntlClientProvider>,
    );
    expect(await screen.findByTestId("whatsapp-failures-load-error")).toBeInTheDocument();
  });
});
