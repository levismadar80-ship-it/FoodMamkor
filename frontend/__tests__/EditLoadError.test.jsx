/**
 * MEH-4467: an owner's edit page that did not load. A missing item says so and
 * offers nothing to press; a failed request offers «נסו שוב», and the event
 * page sends the request again. Before, a dropped connection said «האירוע לא
 * נמצא», as if the event was deleted.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";

const get = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ default: { get } }));
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "7" }) }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/",
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));
const auth = vi.hoisted(() => ({ user: { role: "producer" }, loading: false }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth }));
vi.mock("@/components/EventForm", () => ({ default: () => <div data-testid="form" /> }));
vi.mock("@/components/ExperienceForm", () => ({ default: () => <div data-testid="form" /> }));
vi.mock("@/components/RecipeForm", () => ({ default: () => <div data-testid="form" /> }));

import EditEventPage from "@/app/[locale]/producer/dashboard/events/[id]/edit/page";
import EditExperiencePage from "@/app/[locale]/producer/dashboard/experiences/[id]/edit/page";
import EditRecipePage from "@/app/[locale]/producer/dashboard/recipes/[id]/edit/page";

const show = (Page) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <Page />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  get.mockReset();
});

describe.each([
  ["event", EditEventPage, he.dashboard.producer.manage_events.not_found],
  ["workshop", EditExperiencePage, he.dashboard.producer.manage_experiences.not_found],
  ["recipe", EditRecipePage, he.error.api.recipe_not_found],
])("edit page of a %s that did not load", (_name, Page, missing) => {
  it.each([404, 422])("missing (%i): says so, with nothing to retry", async (status) => {
    get.mockRejectedValue({ response: { status, data: {} } });
    show(Page);
    expect(await screen.findByText(missing)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: he.error.retry })).toBeNull();
  });

  it("a failed connection: does not claim it is missing, and «נסו שוב» loads it", async () => {
    get.mockRejectedValueOnce(new Error("Network Error")).mockResolvedValue({ data: { id: 7 } });
    show(Page);
    const retry = await screen.findByRole("button", { name: he.error.retry });
    expect(screen.queryByText(missing)).toBeNull();
    fireEvent.click(retry);
    expect(await screen.findByTestId("form")).toBeInTheDocument();
    expect(get).toHaveBeenCalledTimes(2);
  });
});
