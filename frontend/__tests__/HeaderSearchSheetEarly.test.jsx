/**
 * A search sent on /producers before the list has loaded its own search
 * (a slow server, a fast finger): the address changes and the path does not,
 * so nothing closed the window over the results.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const push = vi.fn();
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key, useLocale: () => "he" }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/components/EnSearchNotice", () => ({ default: () => null }));
vi.mock("@/lib/use-search-examples", () => ({ useSearchExamples: () => [] }));
vi.mock("@/lib/place-names-context", () => ({ useCityLabel: () => (city) => city }));
vi.mock("@/components/HeroSearch", () => ({
  default: ({ onSearch }) => <Button onClick={() => onSearch?.("לחם מחמצת")}>חיפוש</Button>,
}));

import HeaderSearchSheet from "@/components/HeaderSearchSheet";
import Button from "@/components/ui/Button";

const sendSearch = () => fireEvent.click(screen.getByText("חיפוש"));
afterEach(() => { push.mockClear(); window.history.replaceState(null, "", "/"); });

describe("a search from the header before the list is ready", () => {
  it("goes to the results with what was already chosen, and closes the window", () => {
    window.history.replaceState(null, "", "/producers?category=7");
    const onClose = vi.fn();
    render(<HeaderSearchSheet open fromProducers onClose={onClose} />);
    sendSearch();
    expect(push).toHaveBeenCalledExactlyOnceWith(`/producers?${new URLSearchParams({ category: "7", q: "לחם מחמצת" })}`);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("leaves the search to the list once the list has its own", () => {
    const onSearch = vi.fn();
    render(<HeaderSearchSheet open fromProducers onSearch={onSearch} onClose={() => {}} />);
    sendSearch();
    expect(onSearch).toHaveBeenCalledExactlyOnceWith("לחם מחמצת");
    expect(push).not.toHaveBeenCalled();
  });

  it("on another page the new path closes it, as before", () => {
    const onClose = vi.fn();
    render(<HeaderSearchSheet open onClose={onClose} />);
    sendSearch();
    expect(onClose).not.toHaveBeenCalled();
  });
});
