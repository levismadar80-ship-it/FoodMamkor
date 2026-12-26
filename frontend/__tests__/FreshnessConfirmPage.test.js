/**
 * MEH-4467: the monthly «הכול נכון?» page picks the shop to list from the
 * link's own token, reads it past the cache, and asks its question alone when
 * there is nothing to list.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const read = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ssr-entity-fetch", () => ({ fetchSsrEntity: read }));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(), setRequestLocale: vi.fn() }));
vi.mock("@/app/[locale]/freshness/confirm/ConfirmClient", () => ({ default: () => null }));

import Page from "@/app/[locale]/freshness/confirm/page";

const ID = "22222222-2222-4222-8222-222222222222";
const tokenOf = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
const open = async (token) =>
  (await Page({ params: Promise.resolve({ locale: "he" }), searchParams: Promise.resolve({ token }) })).props;

beforeEach(() => read.mockReset());

describe("freshness confirm page", () => {
  it("lists the shop the token names, read fresh", async () => {
    read.mockResolvedValue({ id: ID, slug: "farm", phone: "0546670415" });
    const { children, token } = await open(tokenOf({ producer_id: ID }));
    expect(read).toHaveBeenCalledWith(expect.objectContaining({ path: "/producers", id: ID, fresh: true }));
    expect(token).toContain("h.");
    expect(children.props.href).toBe("/farm");
    expect(children.props.facts.map((g) => g.lines)).toEqual([["0546670415"]]);
  });

  it.each([["no token", ""], ["not a token", "abc"], ["an id that is not one", tokenOf({ producer_id: "../me" })]])(
    "%s: nothing read, the question alone", async (_, token) => {
      expect((await open(token)).children).toBeNull();
      expect(read).not.toHaveBeenCalled();
    });

  it("a shop not public, or a failed read: the question alone", async () => {
    read.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("down"));
    expect((await open(tokenOf({ producer_id: ID }))).children).toBeNull();
    expect((await open(tokenOf({ producer_id: ID }))).children).toBeNull();
  });
});
