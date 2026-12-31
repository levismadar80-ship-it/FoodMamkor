// MEH-4467: «אם זו טעות, כתבו לנו» on a refused join comes with the link.
import { describe, it, expect, vi } from "vitest";
import { screen } from "@testing-library/react";

import GroupBuyJoinError, { joinErrorKind } from "@/components/group-buy/GroupBuyJoinError";
import he from "../messages/he.json";
import { renderHe } from "./helpers/render-with-he";

vi.mock("@/i18n/navigation", async () => ({ Link: (await import("./helpers/plain-link")).PlainLink }));

const refused = (/** @type {string} */ code) => ({ response: { status: 403, data: { detail: { code, message: "x" } } } });

describe("why a join was refused", () => {
  it("a no-show block links to the contact page", () => {
    const text = he.error.api.group_buy_join_blocked_no_shows;
    renderHe(<GroupBuyJoinError text={text} kind={joinErrorKind(refused("group_buy_join_blocked_no_shows"))} />);
    expect(screen.getByTestId("group-buy-join-error").textContent).toContain(text);
    expect(screen.getByTestId("group-buy-blocked-contact")).toHaveAttribute("href", "/contact");
  });

  it("any other refusal is the text alone, and no text is nothing", () => {
    expect(joinErrorKind(refused("group_buy_full"))).toBeNull();
    const { rerender } = renderHe(<GroupBuyJoinError text="שגיאה" kind={null} />);
    expect(screen.queryByTestId("group-buy-blocked-contact")).toBeNull();
    rerender(<GroupBuyJoinError text="" kind="blocked" />);
    expect(screen.queryByTestId("group-buy-join-error")).toBeNull();
  });

  it("an unverified email keeps its own notice", () => {
    expect(joinErrorKind(refused("email_unverified"))).toBe("unverified");
  });
});
