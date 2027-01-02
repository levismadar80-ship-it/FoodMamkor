// «מיון» on a page that is not /producers (home, category, diet, holiday): the
// order goes with the visitor to the list, and is applied there once.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, renderHook, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "@/messages/he.json";
import LandingSort from "@/components/landing/LandingSort";
import { useSortOnArrival } from "@/lib/mobile-discovery-toolbar";

const push = vi.hoisted(() => vi.fn());
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/" }));

const show = (filterQuery) => render(
  <NextIntlClientProvider locale="he" messages={messages}><LandingSort filterQuery={filterQuery} /></NextIntlClientProvider>,
);
const pick = (value) => fireEvent.change(screen.getByRole("combobox"), { target: { value } });

describe("LandingSort", () => {
  beforeEach(() => push.mockClear());

  it.each([["category=4", "/producers?category=4"], ["", "/producers"]])("with %j opens %s", (query, href) => {
    show(query);
    pick("newest");
    expect(push).toHaveBeenCalledWith(href);
  });

  it("the list applies the picked order once, and only when its rows are in", () => {
    show("category=4");
    pick("newest");
    const apply = vi.fn();
    const { rerender, unmount } = renderHook(({ ready }) => useSortOnArrival("/producers", ready, apply), { initialProps: { ready: false } });
    expect(apply).not.toHaveBeenCalled();
    rerender({ ready: true });
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith("newest");
    unmount();
    renderHook(() => useSortOnArrival("/producers", true, apply));
    expect(apply).toHaveBeenCalledTimes(1);
  });
});
