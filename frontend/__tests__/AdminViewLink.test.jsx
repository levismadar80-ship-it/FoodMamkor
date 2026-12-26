import { createElement } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";

/** «צפייה» never opens a 404 (MEH-4467). */

const apiMock = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, ...rest }) => createElement("a", { href, ...rest }, children) }));

import AdminViewLink from "@/app/[locale]/admin/producers/AdminViewLink";
import { ProducerActions } from "@/app/[locale]/admin/producers/AdminProducersTable";

const show = (producer) =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <AdminViewLink producer={{ id: "p1", slug: "meshek", ...producer }} />
    </NextIntlClientProvider>,
  );

describe("admin view link", () => {
  beforeEach(() => apiMock.post.mockReset());

  it("links an approved business to its public page", () => {
    show({ status: "approved" });
    expect(screen.getByRole("link", { name: he.admin.common.view })).toHaveAttribute("href", "/meshek");
  });

  it.each(["pending", "rejected", "changes_requested"])("offers nothing for a %s business", (status) => {
    show({ status, has_owner: true });
    expect(screen.queryByText(he.admin.common.view)).not.toBeInTheDocument();
  });

  it("opens a preview link for a draft with no owner", async () => {
    const tab = { location: { href: "" }, close: vi.fn() };
    const open = vi.spyOn(globalThis, "open").mockReturnValue(tab);
    apiMock.post.mockResolvedValue({ data: { url: "https://mehamakor.co.il/v/abc123def456", expires_at: "2026-12-31T00:00:00Z" } });
    show({ status: "draft", has_owner: false });
    fireEvent.click(screen.getByRole("button", { name: he.admin.common.view }));
    expect(open).toHaveBeenCalledWith("", "_blank");
    await waitFor(() => expect(tab.location.href).toContain("/v/abc123def456"));
    expect(apiMock.post).toHaveBeenCalledWith("/admin/producers/p1/preview-link");
    open.mockRestore();
  });

  it("a double press opens one tab and mints one link", async () => {
    const tab = { location: { href: "" }, close: vi.fn() };
    const open = vi.spyOn(globalThis, "open").mockReturnValue(tab);
    apiMock.post.mockResolvedValue({ data: { url: "https://mehamakor.co.il/v/abc123def456", expires_at: "2026-12-31T00:00:00Z" } });
    show({ status: "draft", has_owner: false });
    const button = screen.getByRole("button", { name: he.admin.common.view });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(tab.location.href).toContain("/v/abc123def456"));
    expect(open).toHaveBeenCalledTimes(1);
    expect(apiMock.post).toHaveBeenCalledTimes(1);
    open.mockRestore();
  });

  it("keeps the list row of a pending business free of a dead view link", () => {
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <ProducerActions producer={{ id: "p1", slug: "meshek", name: "משק", status: "pending" }} />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByRole("link", { name: he.admin.common.view })).not.toBeInTheDocument();
  });
});
