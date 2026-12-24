import { describe, expect, it, vi } from "vitest";

const captureException = vi.fn();
vi.mock("@/lib/sentry-capture", () => ({ captureException: (...args) => captureException(...args) }));

import { onSignOut, runSignOutCleanups } from "@/lib/sign-out-cleanup";

describe("what a sign-out forgets", () => {
  it("one «forget» that throws stops neither the next one nor the sign-out itself, and is reported", () => {
    const failure = new Error("first forget failed");
    const second = vi.fn();
    onSignOut(() => {
      throw failure;
    });
    onSignOut(second);

    expect(() => runSignOutCleanups()).not.toThrow();
    expect(second).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(failure);
  });
});
