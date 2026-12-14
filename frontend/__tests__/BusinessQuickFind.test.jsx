import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import BusinessQuickFind, { matchBusinessFind } from "@/app/[locale]/producer/[id]/components/BusinessQuickFind";
import { useHeaderDiscoveryToolbar } from "@/lib/mobile-discovery-toolbar";

vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/my-bakery",
  Link: ({ href, children }) => <a href={href}>{children}</a>,
}));

const flour = { id: "a", name: "לחם כוסמין", description: "מחמצת" };
const bag = { id: "b", name: "מארז", description: "שוקולד" };
const topic = { id: "location", terms: ["חיפה", "שעות"] };

function HeaderHarness({ onGlobal }) {
  const toolbar = useHeaderDiscoveryToolbar("/my-bakery");
  return <button type="button" onClick={() => toolbar?.onOpenScopedSearch?.(onGlobal)}>{toolbar?.searchLabel || "Search"}</button>;
}

describe("business quick find", () => {
  it("uses the current business catalogue and confirmed section metadata", () => {
    expect(matchBusinessFind("מחמצת", [flour, bag], [topic])).toEqual({ products: [flour], topics: [] });
    expect(matchBusinessFind("חיפה", [flour, bag], [topic])).toEqual({ products: [], topics: [topic] });
    expect(matchBusinessFind("unknown", [flour, bag], [topic])).toEqual({ products: [], topics: [] });
  });

  it("typing stays local; only the explicit action passes the question to the scoped assistant", async () => {
    const onAsk = vi.fn(), onGlobal = vi.fn();
    render(<><HeaderHarness onGlobal={onGlobal} /><BusinessQuickFind
      producer={{ id: "my", name: "המאפייה", products: [flour, bag] }}
      prompts={[]} flags={{ products: true }} onProduct={vi.fn()} onAsk={onAsk} /></>);
    fireEvent.click(screen.getByRole("button", { name: "find_label" }));
    const input = screen.getByTestId("business-find-input");
    fireEvent.change(input, { target: { value: "כוסמין" } });
    expect(screen.getByText("לחם כוסמין")).toBeVisible();
    expect(screen.queryByText("מארז")).toBeNull();
    fireEvent.change(input, { target: { value: "יש איסוף בשישי?" } });
    expect(screen.getByRole("status")).toHaveTextContent("find_no_results");
    expect(onAsk).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("business-find-ask"));
    await waitFor(() => expect(onAsk).toHaveBeenCalledExactlyOnceWith("יש איסוף בשישי?"));
    expect(onGlobal).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "find_label" }));
    fireEvent.click(screen.getByRole("button", { name: "find_global" }));
    await waitFor(() => expect(onGlobal).toHaveBeenCalledTimes(1));
  });

  it("still exposes confirmed sections and the assistant when there is no catalogue", () => {
    render(<BusinessQuickFind producer={{ id: "my", name: "המאפייה" }}
      prompts={[]} flags={{ location: true }} onProduct={vi.fn()} onAsk={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "find_label" }));
    expect(screen.getByRole("button", { name: "find_location" })).toBeVisible();
    expect(screen.getByTestId("business-find-ask")).toBeVisible();
    expect(screen.queryByRole("button", { name: "find_products" })).toBeNull();
  });
});
