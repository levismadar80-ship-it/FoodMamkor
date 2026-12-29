/**
 * MEH-4467 — the owner's three edit screens. Each said «not found» for any
 * failed read, so on a weak connection an owner was told her event is gone.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import api from "@/lib/api";
import { getToasts } from "@/lib/toast";
import he from "@/messages/he.json";
import EditEventPage from "@/app/[locale]/producer/dashboard/events/[id]/edit/page";
import EditExperiencePage from "@/app/[locale]/producer/dashboard/experiences/[id]/edit/page";
import EditRecipePage from "@/app/[locale]/producer/dashboard/recipes/[id]/edit/page";

const push = vi.fn();
const eventForm = vi.hoisted(() => ({ onSuccess: () => {} }));
const auth = vi.hoisted(() => ({ value: { user: { role: "producer" }, loading: false } }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth.value }));
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "7" }) }));
vi.mock("@/i18n/navigation", () => {
  const router = { push: (/** @type {string} */ to) => push(to) };
  return { useRouter: () => router };
});
vi.mock("next-intl", () => ({ useTranslations: (/** @type {string} */ ns) => (/** @type {string} */ k) => `${ns}.${k}` }));
vi.mock("@/components/ui/DashboardPage", () => ({ default: ({ children }) => <main>{children}</main> }));
vi.mock("@/components/EventForm", () => ({
  default: ({ initial, onSuccess }) => {
    eventForm.onSuccess = onSuccess;
    return <p>form {initial.title}</p>;
  },
}));
vi.mock("@/components/ExperienceForm", () => ({ default: ({ initial }) => <p>form {initial.title}</p> }));
vi.mock("@/components/RecipeForm", () => ({ default: ({ initial }) => <p>form {initial.title}</p> }));

const answered = (status) => Object.assign(new Error(String(status)), { response: { status, data: {} } });
const SCREENS = [
  ["event", EditEventPage, "/events/7", "dashboard.producer.manage_events.not_found"],
  ["experience", EditExperiencePage, "/experiences/7", "dashboard.producer.manage_experiences.not_found"],
  ["recipe", EditRecipePage, "/producers/me/recipes/7", "error.api.recipe_not_found"],
];

beforeEach(() => {
  api.get.mockReset();
  push.mockReset();
  auth.value = { user: { role: "producer" }, loading: false };
});

describe.each(SCREENS)("edit %s", (_name, Page, path, missing) => {
  it.each([["no answer", new Error("Network Error")], ["503", answered(503)]])("%s: did not load, and a retry opens the form", async (_kind, error) => {
    api.get.mockRejectedValueOnce(error).mockResolvedValue({ data: { title: "כותרת" } });
    render(<Page />);
    const retry = await screen.findByTestId("owner-item-load-failed-retry");
    expect(screen.queryByText(missing)).toBeNull();
    fireEvent.click(retry);
    expect(await screen.findByText("form כותרת")).toBeTruthy();
    expect(api.get.mock.calls).toEqual([[path], [path]]);
  });

  it("404: not found, with no retry", async () => {
    api.get.mockRejectedValue(answered(404));
    render(<Page />);
    expect(await screen.findByText(missing)).toBeTruthy();
    expect(screen.queryByTestId("owner-item-load-failed")).toBeNull();
  });

  it("someone who is not a business goes to the login page", async () => {
    auth.value = { user: null, loading: false };
    render(<Page />);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/login"));
    expect(api.get).not.toHaveBeenCalled();
  });
});

it("an edited event is told as updated on the way back to the list", async () => {
  api.get.mockResolvedValue({ data: { title: "כותרת" } });
  render(<EditEventPage />);
  await screen.findByText("form כותרת");
  act(() => eventForm.onSuccess());
  expect(getToasts().map((toast) => [toast.type, toast.message])).toEqual([["success", "dashboard.producer.manage_events.toast_updated"]]);
  expect(push).toHaveBeenCalledWith("/producer/dashboard/events");
  expect(he.dashboard.producer.manage_events.toast_updated).toBe("האירוע עודכן");
});
