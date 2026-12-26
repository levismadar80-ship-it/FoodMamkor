/**
 * MEH-3506 — a link to a card is followed once: saving an answer later must not
 * open that card again, and a second tap on the same link must.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import EditPage from "@/app/[locale]/producer/dashboard/edit/page";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));
const auth = { user: { id: 1, role: "producer" }, loading: false };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth }));
const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/producer/dashboard/edit",
  // eslint-disable-next-line design-system/no-html-anchor -- the stand-in for ui/Link itself
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => ({ get: (k) => (k === "group" ? "contact" : null) }) }));
vi.mock("@/components/ProductsSection", () => ({ default: () => null }));

const FAQ = { id: "f1", question: "אפשר לשלם במזומן?", answer: "רק באשראי" };
const PROFILE = {
  id: 1, name: "מאפיית השקמה", city: "זכרון יעקב", images: [], categories: [{ name: "לחמים ואפייה" }],
  has_physical_location: false, delivery_nationwide: true, custom_questions: [], phone: "0501234567",
  primary_contact_method: "whatsapp", faqs: [FAQ],
};
const isOpen = (key) => screen.getByTestId(`accordion-${key}`).getAttribute("aria-expanded") === "true";

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollIntoView = vi.fn();
  window.history.replaceState(null, "", "/producer/dashboard/edit?group=contact#payment-info");
  api.get.mockImplementation((url) => Promise.resolve({ data: url === "/producers/me" ? PROFILE : [] }));
  api.post.mockResolvedValue({ data: [{ id: "f1", subject: "payment" }] });
  api.put.mockResolvedValue({ data: { ...FAQ, answer: "גם במזומן" } });
});
afterEach(() => window.history.replaceState(null, "", "/"));

describe("a card link on the edit page (MEH-3506)", () => {
  it("is followed once; a save keeps her card open, a second tap follows it again", async () => {
    render(<NextIntlClientProvider locale="he" messages={he} onError={() => {}}><EditPage /></NextIntlClientProvider>);
    await waitFor(() => expect(isOpen("payment-info")).toBe(true));

    fireEvent.click(screen.getByTestId("accordion-questions"));
    await waitFor(() => expect(isOpen("questions")).toBe(true));
    fireEvent.click(screen.getByTestId("faq-edit"));
    fireEvent.change(screen.getByTestId("faq-answer"), { target: { value: "גם במזומן" } });
    fireEvent.click(screen.getByTestId("faq-save"));
    await waitFor(() => expect(screen.queryByTestId("faq-form")).toBeNull());
    // The effects of the save, where the card re-opened: they end with a second check.
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    await screen.findByTestId("faq-conflict-link");
    expect(isOpen("questions")).toBe(true);
    expect(isOpen("payment-info")).toBe(false);

    fireEvent.click(await screen.findByTestId("faq-conflict-link"));
    await waitFor(() => expect(isOpen("payment-info")).toBe(true));
  });
});
