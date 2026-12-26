import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import BusinessQuickFind, { matchBusinessFind } from "@/app/[locale]/producer/[id]/components/BusinessQuickFind";

vi.mock("next-intl", () => ({ useTranslations: () => (key, values) => key === "find_at" ? `חיפוש אצל ${values.name}` : key }));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/my-bakery",
  // eslint-disable-next-line design-system/no-html-anchor -- a test double of the router Link
  Link: ({ href, children }) => <a href={href}>{children}</a>,
}));

const flour = { id: "a", name: "לחם כוסמין", description: "מחמצת" };
const bag = { id: "b", name: "מארז", description: "שוקולד" };
const topic = { id: "location", terms: ["חיפה", "שעות"] };

describe("business quick find", () => {
  it("uses the current business catalogue and confirmed section metadata", () => {
    expect(matchBusinessFind("מחמצת", [flour, bag], [topic])).toEqual({ products: [flour], topics: [] });
    expect(matchBusinessFind("חיפה", [flour, bag], [topic])).toEqual({ products: [], topics: [topic] });
    expect(matchBusinessFind("unknown", [flour, bag], [topic])).toEqual({ products: [], topics: [] });
  });

  it("typing stays in the page; only the explicit action sends the question", async () => {
    const onAsk = vi.fn();
    render(<BusinessQuickFind
      producer={{ id: "my", name: "המאפייה", products: [flour, bag] }}
      prompts={[]} pageLabels={{ hours: "hours", clear: "clear" }} flags={{ products: true }} onProduct={vi.fn()} onAsk={onAsk} />);
    const input = screen.getByTestId("business-find-input");
    expect(screen.queryByTestId("business-find-results")).toBeNull();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "כוסמין" } });
    expect(screen.getByText("לחם כוסמין")).toBeVisible();
    expect(screen.queryByText("מארז")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.change(input, { target: { value: "יש איסוף בשישי?" } });
    expect(screen.getByRole("status")).toHaveTextContent("find_no_results");
    expect(onAsk).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("business-find-ask"));
    await waitFor(() => expect(onAsk).toHaveBeenCalledExactlyOnceWith("יש איסוף בשישי?"));
  });

  it("still exposes confirmed sections and the assistant when there is no catalogue", () => {
    render(<BusinessQuickFind producer={{ id: "my", name: "המאפייה" }}
      prompts={[]} pageLabels={{ hours: "hours", clear: "clear" }} flags={{ location: true }} onProduct={vi.fn()} onAsk={vi.fn()} />);
    fireEvent.focus(screen.getByTestId("business-find-input"));
    expect(screen.getByRole("button", { name: "find_location" })).toBeVisible();
    expect(screen.getByTestId("business-find-ask")).toBeVisible();
    expect(screen.queryByRole("button", { name: "find_products" })).toBeNull();
  });

  it("only suggests the assistant for a typed miss, and can carry the query to site search", () => {
    const onAsk = vi.fn();
    const searchSite = vi.fn();
    render(<BusinessQuickFind producer={{ id: "my", name: "המאפייה", products: [flour] }}
      prompts={[]} pageLabels={{ hours: "hours", clear: "clear" }} flags={{ products: true }} onProduct={vi.fn()} onAsk={onAsk} searchSite={searchSite} />);
    const input = screen.getByTestId("business-find-input");
    expect(screen.getByTestId("business-find-scope")).toHaveTextContent("חיפוש אצל המאפייה");
    expect(input).toHaveAccessibleName("חיפוש אצל המאפייה");
    expect(screen.queryByTestId("business-find-ask")).toBeNull();
    fireEvent.change(input, { target: { value: "כוסמין" } });
    expect(screen.getByRole("button", { name: "לחם כוסמין" })).toBeVisible();
    expect(screen.queryByTestId("business-find-ask")).toBeNull();
    fireEvent.change(input, { target: { value: "מתי פתוח בשישי?" } });
    expect(onAsk).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("business-find-global"));
    expect(searchSite).toHaveBeenCalledExactlyOnceWith("מתי פתוח בשישי?");
    expect(onAsk).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("business-find-ask"));
    expect(onAsk).toHaveBeenCalledExactlyOnceWith("מתי פתוח בשישי?");
  });
});
