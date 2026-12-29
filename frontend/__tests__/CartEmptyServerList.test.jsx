/**
 * Skills-sweep F1: on the empty cart the heading «בתי עסק שמקבלים הזמנות באתר» was
 * drawn over card frames while loading, then the row was removed (fewer than
 * three businesses). The server now reads the list and the page passes it on.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { SWRConfig } from "swr";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => new Promise(() => {})) } }));
vi.mock("@/lib/empty-page-businesses-ssr", () => ({ emptyPageBusinesses: vi.fn() }));
vi.mock("next-intl/server", () => ({ setRequestLocale: vi.fn(), getTranslations: vi.fn() }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock("@/i18n/navigation", async () => ({
  // A business card prefetches on intent (useIntentPrefetch → useRouter).
  useRouter: () => ({ prefetch: () => {} }),
  Link: (await import("next/link")).default,
}));

import CartPage from "@/app/[locale]/cart/page";
import { emptyPageBusinesses } from "@/lib/empty-page-businesses-ssr";

const business = (n) => ({ id: n, name: `עסק ${n}`, slug: `biz-${n}`, images: [] });

async function show() {
  const page = await CartPage({ params: Promise.resolve({ locale: "he" }) });
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{page}</NextIntlClientProvider>
    </SWRConfig>,
  );
}

beforeEach(() => localStorage.clear());

describe("empty cart: the list the server read", () => {
  it("draws no heading and no frames when too few businesses qualify", async () => {
    vi.mocked(emptyPageBusinesses).mockResolvedValue([business(1), business(2)]);
    await show();
    expect(await screen.findByTestId("cart-empty")).toBeInTheDocument();
    expect(screen.queryByText(he.empty_pages.order_heading)).not.toBeInTheDocument();
    expect(screen.queryByTestId("empty-page-strip-loading")).not.toBeInTheDocument();
  });

  it("draws the row at once when enough qualify", async () => {
    vi.mocked(emptyPageBusinesses).mockResolvedValue([business(1), business(2), business(3)]);
    await show();
    expect(await screen.findByText(he.empty_pages.order_heading)).toBeInTheDocument();
    expect(screen.queryByTestId("empty-page-strip-loading")).not.toBeInTheDocument();
    expect(emptyPageBusinesses).toHaveBeenCalledWith("order");
  });
});
