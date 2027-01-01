import { createElement } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";

/** «צפייה» never opens a 404 (MEH-4467). */

const apiMock = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, ...rest }) => createElement("a", { href, ...rest }, children) }));

import AdminViewLink from "@/app/[locale]/admin/producers/AdminViewLink";
import { ProducerActions } from "@/app/[locale]/admin/producers/AdminProducersTable";

const show = (producer) =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <AdminViewLink producer={{ id: "p1", slug: "meshek", name: "משק", ...producer }} />
    </NextIntlClientProvider>,
  );

describe("admin view link", () => {
  beforeEach(() => {
    apiMock.post.mockReset();
    apiMock.get.mockResolvedValue({ data: { producer_ids: ["11111111-2222-4333-8444-555555555555"] } });
  });

  it("opens a hidden test business by its id: its public address is a 404", async () => {
    show({ id: "11111111-2222-4333-8444-555555555555", status: "approved" });
    await waitFor(() =>
      expect(screen.getByRole("link", { name: new RegExp(`^${he.admin.common.view}: `) })).toHaveAttribute(
        "href", "/producer/11111111-2222-4333-8444-555555555555?preview=1",
      ),
    );
  });

  it("links an approved business to its public page", async () => {
    show({ status: "approved" });
    await waitFor(() =>
      expect(screen.getByRole("link", { name: new RegExp(`^${he.admin.common.view}: `) })).toHaveAttribute("href", "/meshek"),
    );
  });

  it("opens by id when the list of hidden businesses did not load", async () => {
    vi.resetModules(); // the list is read once and kept
    apiMock.get.mockClear().mockRejectedValue(new Error("offline"));
    const { default: Fresh } = await import("@/app/[locale]/admin/producers/AdminViewLink");
    const intl = await import("next-intl");
    render(
      <intl.NextIntlClientProvider locale="he" messages={he}>
        <Fresh producer={{ id: "p1", slug: "meshek", name: "משק", status: "approved" }} />
      </intl.NextIntlClientProvider>,
    );
    await waitFor(() => expect(apiMock.get).toHaveBeenCalled());
    expect(screen.getByRole("link", { name: new RegExp(`^${he.admin.common.view}: `) })).toHaveAttribute("href", "/producer/p1?preview=1");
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
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${he.admin.common.view}: `) }));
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
    const button = screen.getByRole("button", { name: new RegExp(`^${he.admin.common.view}: `) });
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
    expect(screen.queryByRole("link", { name: new RegExp(`^${he.admin.common.view}: `) })).not.toBeInTheDocument();
  });
});
