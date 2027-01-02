/**
 * MEH-2558 — SaveButton, the heart for a recipe / event / experience.
 * Cells: guest tap (login prompt, no API, intent stored) · signed-in save
 * (POST to the right type, cache + aria) · signed-in unsave (DELETE) · a
 * failed save rolls back · already-saved item renders filled from the cache ·
 * the guest's save finishes by itself after sign-in.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: () => (key) =>
    ({
      default_message: "כדי לשמור עסקים אוהבים — היכנסו",
      close_aria: "סגירת החלונית",
      title: "רוצה לשמור? 🌿",
      login_cta: "היכנסו",
      dismiss_cta: "אולי אחר כך",
      saved_toast: "נשמר במועדפים",
      removed_toast: "הוסר מהמועדפים",
      add_aria: "הוסיפו למועדפים",
      remove_aria: "הסר ממועדפים",
      login_prompt_message_saved_item: "כדי לשמור למועדפים, היכנסו",
      generic: "משהו השתבש",
    })[key] ?? key,
}));

const mockUser = { current: null };
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: mockUser.current }),
}));

vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn().mockResolvedValue({ data: [] }),
    post: vi.fn().mockResolvedValue({}),
    delete: vi.fn().mockResolvedValue({}),
  },
}));

vi.mock("@/lib/toast", () => {
  const showToast = vi.fn();
  showToast.success = vi.fn();
  showToast.error = vi.fn();
  showToast.info = vi.fn();
  return { showToast, dismissToast: vi.fn() };
});

vi.mock("@phosphor-icons/react", () => ({
  HeartStraight: (props) => <span data-testid="heart-icon" data-weight={props.weight} />,
  X: () => <span />,
}));

// The sign-in window loads when it is opened; here it is there at once.
vi.mock("@/components/ui/window-chunk", () => ({ windowChunk: (load) => load, WindowLoading: () => null }));
vi.mock("next/dynamic", async () => ({ default: (await import("./helpers/real-dynamic")).realDynamic() }));

import SaveButton from "@/components/SaveButton";
import LoginPromptModal from "@/components/LoginPromptModal";
import { showReal } from "./helpers/real-dynamic";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import { isSaved, resetSavedCache, setSavedLocal } from "@/lib/saved-cache";
import { nextCall, untilCalled } from "./helpers/next-call";

showReal({ LoginPromptModal });

const RID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  mockUser.current = null;
  resetSavedCache();
  sessionStorage.clear();
  localStorage.clear();
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: [] });
  api.post.mockResolvedValue({});
  api.delete.mockResolvedValue({});
});

describe("SaveButton — guest", () => {
  it("opens the login prompt with the saved-item message and calls no API", () => {
    render(<SaveButton itemType="recipe" itemId={RID} />);
    fireEvent.click(screen.getByRole("button", { name: "הוסיפו למועדפים" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("כדי לשמור למועדפים, היכנסו")).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    expect(JSON.parse(sessionStorage.getItem("pending_action"))).toMatchObject({
      type: "save:recipe",
      producerId: RID,
    });
  });
});

describe("SaveButton — signed in", () => {
  beforeEach(() => {
    mockUser.current = { id: 1 };
  });

  it("saves to the type's endpoint and fills the heart", async () => {
    render(<SaveButton itemType="event" itemId={RID} />);
    fireEvent.click(screen.getByRole("button", { name: "הוסיפו למועדפים" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(`/users/me/saved/event/${RID}`));
    expect(isSaved("event", RID)).toBe(true);
    expect(isSaved("recipe", RID)).toBe(false);
    expect(screen.getByRole("button")).toHaveAttribute("aria-pressed", "true");
    expect(showToast.success).toHaveBeenCalled();
  });

  it("renders filled when the cache already holds the item, and unsaves", async () => {
    api.get.mockResolvedValue({ data: [{ item_type: "recipe", item_id: RID }] });
    render(<SaveButton itemType="recipe" itemId={RID} />);
    const btn = await screen.findByRole("button", { name: "הסר ממועדפים" });
    expect(btn).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(btn);
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith(`/users/me/saved/recipe/${RID}`));
    expect(isSaved("recipe", RID)).toBe(false);
  });

  it("rolls back when the save fails", async () => {
    api.post.mockRejectedValue({ response: { status: 500 } });
    render(<SaveButton itemType="recipe" itemId={RID} />);
    fireEvent.click(screen.getByRole("button", { name: "הוסיפו למועדפים" }));
    await waitFor(() => expect(showToast.error).toHaveBeenCalled());
    expect(isSaved("recipe", RID)).toBe(false);
    expect(screen.getByRole("button")).toHaveAttribute("aria-pressed", "false");
  });

  it("a heart elsewhere on the page follows the shared cache", async () => {
    render(<SaveButton itemType="recipe" itemId={RID} />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    setSavedLocal("recipe", RID, true);
    await waitFor(() =>
      expect(screen.getByRole("button")).toHaveAttribute("aria-pressed", "true"),
    );
  });

  it("finishes a guest's save after sign-in", async () => {
    sessionStorage.setItem(
      "pending_action",
      JSON.stringify({ type: "save:recipe", producerId: RID, scrollY: 0 }),
    );
    window.scrollTo = vi.fn();
    // Awaits the POST itself, like the ProducerUpdatesButton resume test
    // (helpers/next-call.js). Measured 17/12: the POST comes 6 microtask
    // turns after render, with no timer or render between, in the local
    // reproduction. The CI timeout (run 50132688526) remains unexplained;
    // [stall-report] measures real timer lateness, not its cause.
    const post = nextCall(api.post);
    render(<SaveButton itemType="recipe" itemId={RID} />);
    const [url] = await untilCalled(post);
    expect(url).toBe(`/users/me/saved/recipe/${RID}`);
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem("pending_action")).toBeNull();
  });
  it.each([
    { label: "a different item", nextId: "22222222-2222-4222-8222-222222222222", nextUser: { id: 1 }, savedItems: [{ item_type: "recipe", item_id: RID }] },
    { label: "a different account", nextId: RID, nextUser: { id: 2 }, savedItems: [] },
    { label: "sign-out", nextId: RID, nextUser: null, savedItems: [] },
  ])("does not replay a deferred save after $label", async ({ nextId, nextUser, savedItems }) => {
    const { promise: load, resolve } = Promise.withResolvers();
    api.get.mockReturnValueOnce(load);
    sessionStorage.setItem("pending_action", JSON.stringify({ type: "save:recipe", producerId: RID, scrollY: 0 }));
    window.scrollTo = vi.fn();
    const { rerender } = render(<SaveButton itemType="recipe" itemId={RID} />);
    mockUser.current = nextUser;
    rerender(<SaveButton itemType="recipe" itemId={nextId} />);
    await act(async () => {
      resolve({ data: savedItems });
      await load;
    });
    expect(api.post).not.toHaveBeenCalled();
    expect(api.delete).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

});

// MEH-2559 review (F7): the "row" look is a 32px face inside a 44px target,
// and an unknown variant falls back to the hero circle, never to no styling.
it("names what it saves, so a list of hearts is not one repeated name (MEH-4467)", () => {
  render(<SaveButton itemType="recipe" itemId={RID} itemName="עוגת גזר" />);
  expect(screen.getByRole("button", { name: "הוסיפו למועדפים: עוגת גזר" })).toBeInTheDocument();
});

describe("SaveButton — variants", () => {
  it('"row": a 44px tap target holding a 32px white face', () => {
    render(<SaveButton itemType="event" itemId={RID} variant="row" />);
    const btn = screen.getByTestId("save-event");
    expect(btn.className).toContain("size-touch");
    const face = btn.querySelector(".w-8");
    expect(face).toBeTruthy();
    expect(face.className).toContain("w-8 h-8");
    expect(face.className).toContain("bg-surface/95");
  });

  // MEH-3115: the hero heart took the row's anatomy (Sapir 14/11) — the
  // 44px white circle with a heavy shadow is gone from every photo button.
  it('"overlay" (default): same 44px tap target + 32px face as the row', () => {
    render(<SaveButton itemType="recipe" itemId={RID} />);
    const btn = screen.getByTestId("save-recipe");
    expect(btn.className).toContain("size-touch");
    expect(btn.className).not.toContain("shadow-lg");
    const face = btn.querySelector(".w-8");
    expect(face).toBeTruthy();
    expect(face.className).toContain("bg-surface/95");
  });

  it("an unknown variant falls back to the overlay look", () => {
    render(<SaveButton itemType="recipe" itemId={RID} variant="nope" />);
    expect(screen.getByTestId("save-recipe").querySelector(".w-8")).toBeTruthy();
  });
});
