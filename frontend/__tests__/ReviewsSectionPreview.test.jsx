/** The owner's «share your shop» invitation stays out of the preview of the page, where the shop may not be up yet (MEH-4467). */
import { expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { PreviewModeProvider } from "@/lib/preview-mode";

const api = vi.hoisted(() => ({ get: vi.fn(async () => ({ data: [] })) }));
vi.mock("@/lib/api", () => ({ default: api }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }), useOptionalAuth: () => ({ user: null }) }));
vi.mock("@/i18n/navigation", async () => ({ Link: (await import("./helpers/plain-link")).PlainLink, useRouter: () => ({}), usePathname: () => "/" }));

// The section reads its list when it is near the screen: here it always is.
vi.stubGlobal("IntersectionObserver", class {
  constructor(seen) { this.seen = seen; }
  observe(target) { this.seen([{ isIntersecting: true, target }]); }
  disconnect() {}
  unobserve() {}
});

const { default: ReviewsSection } = await import("@/components/ReviewsSection");

it.each([["the page itself", false], ["the preview", true]])("no reviews, the owner on %s", async (_where, preview) => {
  const section = <ReviewsSection producerId={`p-${preview}`} isOwner />;
  render(<NextIntlClientProvider locale="he" messages={he} onError={() => {}}>{preview ? <PreviewModeProvider>{section}</PreviewModeProvider> : section}</NextIntlClientProvider>);
  await waitFor(() => expect(api.get).toHaveBeenCalledWith(expect.stringContaining(`p-${preview}`), expect.anything()));
  await waitFor(() => expect(Boolean(screen.queryByText(he.reviews.owner_empty_cta))).toBe(!preview));
});

it("sends the owner to the review-request link, not to the shop link, which not every customer can write from", async () => {
  render(<NextIntlClientProvider locale="he" messages={he} onError={() => {}}><ReviewsSection producerId="p-cta" isOwner /></NextIntlClientProvider>);
  expect(await screen.findByRole("link", { name: he.reviews.owner_empty_cta })).toHaveAttribute("href", "/producer/dashboard/reviews");
});
