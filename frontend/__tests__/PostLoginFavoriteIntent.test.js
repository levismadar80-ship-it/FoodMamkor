import { afterEach, describe, expect, it } from "vitest";
import { cancelFavoriteOnLogin, clearPendingAction, enqueueFavoriteOnLogin, readPendingAction } from "@/lib/post-login-action";

afterEach(clearPendingAction);

describe("guest favorite intent", () => {
  it("dismissal cannot leave a save pending for a later unrelated login", () => {
    enqueueFavoriteOnLogin("business-a");
    cancelFavoriteOnLogin("business-a");
    expect(readPendingAction()).toBeNull();
  });

  it("only cancels the matching request", () => {
    enqueueFavoriteOnLogin("business-a");
    enqueueFavoriteOnLogin("business-b");
    cancelFavoriteOnLogin("business-a");
    expect(readPendingAction()).toEqual({ verb: "favorite", payload: "business-b" });
  });
});
