// 22/12/2026 (Sapir's decision card): the home «היכרות» band shows a business
// the visitor can get food from when her place is known, and the weekly pick
// for everyone when it is not.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { SWRConfig } from "swr";

const get = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ default: { get } }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, ...p }) => <button type="button" data-href={href} {...p}>{children}</button> }));
vi.mock("@/components/FadeInSection", () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock("@/app/[locale]/home/HomeFeaturedProducts", () => ({ default: () => null }));

import he from "@/messages/he.json";
import HomeFeaturedForPlace from "@/app/[locale]/home/HomeFeaturedForPlace";
import { ProducersFeedSchema } from "@/lib/schemas";

const SEED = { id: "seed", name: "הבחירה השבועית", quote: "q", href: "/seed" };
const row = (n, over) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  name: `עסק ${n}`,
  city: "חיפה",
  short_description: "שורה",
  images: ["https://res.cloudinary.com/demo/image/upload/a.jpg"],
  categories: [],
  ...over,
});
const show = (props) =>
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <NextIntlClientProvider locale="he" messages={he}>
        <HomeFeaturedForPlace featured={SEED} {...props} />
      </NextIntlClientProvider>
    </SWRConfig>,
  );
const heading = () => screen.getByRole("heading", { level: 3 });

describe("HomeFeaturedForPlace", () => {
  beforeEach(() => get.mockReset());

  it("the fixture rows pass the feed schema", () => {
    expect(ProducersFeedSchema.parse([row(1, { delivers: true })])).toHaveLength(1);
  });

  it("no known place: the pick for everyone, and no request", () => {
    show({});
    expect(heading()).toHaveTextContent(SEED.name);
    expect(get).not.toHaveBeenCalled();
  });

  it("a city: a business she can get food from, never one with no delivery or pickup", async () => {
    get.mockResolvedValue({ data: [row(1, {}), row(2, { delivers: true, delivery_nationwide: true })] });
    show({ city: "חיפה" });
    await waitFor(() => expect(heading()).toHaveTextContent("עסק 2"));
    expect(get).toHaveBeenCalledWith("/producers", { params: { near_city: "חיפה" } });
    expect(screen.getByTestId("home-featured-handover")).toHaveTextContent("משלוחים לכל הארץ");
  });

  it("keeps the excluded cities through the feed schema: not «לכל הארץ»", async () => {
    get.mockResolvedValue({ data: [row(1, { delivers: true, delivery_nationwide: true, delivery_excluded_cities: ["אילת"] })] });
    show({ city: "חיפה" });
    await waitFor(() => expect(heading()).toHaveTextContent("עסק 1"));
    expect(screen.getByTestId("home-featured-handover")).toHaveTextContent("משלוחים לאזורים נבחרים");
  });

  it("near me wins over a saved city", async () => {
    get.mockResolvedValue({ data: [row(1, { offers_pickup: true, locations: [{ kind: "pickup", city: "עכו" }] })] });
    show({ city: "חיפה", geo: { lat: 32.8, lng: 35 } });
    await waitFor(() => expect(heading()).toHaveTextContent("עסק 1"));
    expect(get).toHaveBeenCalledWith("/producers", { params: { lat: 32.8, lng: 35, radius_km: 30 } });
    expect(screen.getByTestId("home-featured-handover")).toHaveTextContent("איסוף מעכו");
  });

  it("nobody reaches her, or the read fails: the band stays", async () => {
    get.mockResolvedValueOnce({ data: [] });
    const { unmount } = show({ city: "אילת" });
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    expect(heading()).toHaveTextContent(SEED.name);
    unmount();
    get.mockRejectedValueOnce(new Error("down"));
    show({ city: "אילת" });
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect(heading()).toHaveTextContent(SEED.name);
    expect(screen.queryByTestId("home-featured-handover")).not.toBeInTheDocument();
  });
});
