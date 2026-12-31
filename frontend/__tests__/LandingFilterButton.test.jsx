/** MEH-4821: the top bar's filter button on a category, diet or holiday page says its name. */
import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";

const push = vi.hoisted(() => vi.fn());
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/producers/bread" }));
vi.mock("@/components/LocationModalLazy", () => ({ default: ({ onSelectCity }) => <span role="option" aria-selected="false" onClick={() => onSelectCity("חיפה")}>עיר</span> }));
import LandingCityButton from "@/components/landing/LandingCityButton";
import DiscoveryFilterButton from "@/components/DiscoveryFilterButton";
import { useDiscoveryToolbarState } from "@/lib/mobile-discovery-toolbar";

const Bar = () => <DiscoveryFilterButton toolbar={useDiscoveryToolbarState("/producers/bread")} embedded />;
const draw = () => render(
  <NextIntlClientProvider locale="he" messages={he}><LandingCityButton filterQuery="category=1" /><Bar /></NextIntlClientProvider>,
);

it("the filter button is named, and goes to the list with this page's choice", () => {
  draw();
  const button = screen.getByRole("button", { name: he.producers.filters.filter_label });
  fireEvent.click(button);
  expect(push).toHaveBeenCalledWith("/producers?category=1");
});

it("a city picked here is a place to be near, as on the list itself", () => {
  draw();
  fireEvent.click(screen.getByText("עיר"));
  const query = new URLSearchParams(push.mock.calls.at(-1)[0].split("?")[1]);
  expect(Object.fromEntries(query)).toEqual({ city: "חיפה", city_intent: "nearby", category: "1" });
});
