/**
 * MEH-4467: which origin a link the admin sends to a business carries.
 * On admin.mehamakor.co.il a link built from the page's own origin would open
 * the admin's address in the business's browser.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { onAdminHost, publicHome, publicOrigin } from "@/lib/admin-host";

const at = (origin) => vi.stubGlobal("window", { location: new URL(origin) });

afterEach(() => vi.unstubAllGlobals());

describe("lib/admin-host in the browser", () => {
  it("on the admin address, links go to the public site", () => {
    at("https://admin.mehamakor.co.il/admin/outreach");
    expect(onAdminHost()).toBe(true);
    expect(publicOrigin()).toBe("https://mehamakor.co.il");
    expect(publicHome()).toBe("https://mehamakor.co.il");
  });

  it.each(["https://mehamakor.co.il", "https://staging.mehamakor.co.il", "http://localhost:3000"])(
    "on %s, links keep the page's own origin",
    (origin) => {
      at(`${origin}/admin/outreach`);
      expect(onAdminHost()).toBe(false);
      expect(publicOrigin()).toBe(origin);
      expect(publicHome()).toBe("/");
    },
  );
});
