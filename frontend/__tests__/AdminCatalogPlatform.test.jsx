// MEH-4415: the admin sees which platform a business's catalog lives on,
// read from its website link (ADR-044 phase 1).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import AdminCatalogPlatform from "@/components/admin/AdminCatalogPlatform";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));

const mount = () =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <AdminCatalogPlatform producerId="p-9" />
    </NextIntlClientProvider>,
  );

describe("AdminCatalogPlatform", () => {
  beforeEach(() => api.get.mockReset());

  it("names a mypips store and its import path", async () => {
    api.get.mockResolvedValueOnce({
      data: {
        website: "https://mypips.app/sandraperot",
        platform: "mypips",
        source_key: "mypips.app/sandraperot",
        import_path: "existing_import",
      },
    });
    mount();
    const line = screen.getByTestId("admin-catalog-platform");
    await waitFor(() =>
      expect(line).toHaveTextContent("מקור הקטלוג לפי הקישור: mypips · דרך ייבוא: ייבוא מחנות קיימת, כאן למטה"),
    );
    expect(api.get).toHaveBeenCalledWith("/admin/producers/p-9/catalog-platform");
  });

  it("names a business with no link", async () => {
    api.get.mockResolvedValueOnce({
      data: { website: null, platform: "none", source_key: null, import_path: "menu_photo" },
    });
    mount();
    await waitFor(() =>
      expect(screen.getByTestId("admin-catalog-platform")).toHaveTextContent("אין קישור לאתר · דרך ייבוא: צילום תפריט או גיליון"),
    );
  });

  it("renders nothing when the read fails", async () => {
    api.get.mockRejectedValueOnce(new Error("500"));
    mount();
    await waitFor(() => expect(screen.queryByTestId("admin-catalog-platform")).toBeNull());
  });

  it("every platform and path the server can send has copy", () => {
    const copy = he.admin.producers.catalog_platform;
    const platforms = ["mypips", "wix", "shopify", "woocommerce", "yummi", "machine", "marketeat", "rexail", "whatsapp", "instagram", "facebook", "own_site", "none"];
    const paths = ["existing_import", "store_api", "shopify_feed", "structured_data", "menu_photo", "manual"];
    expect(platforms.filter((p) => !copy.platform[p])).toEqual([]);
    expect(paths.filter((p) => !copy.path[p])).toEqual([]);
  });
});
