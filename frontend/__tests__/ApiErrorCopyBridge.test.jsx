/**
 * MEH-1943 (16/12) — the site renders `error.api.<code>` from messages/*.json
 * for EVERY `detailToMessage` call, also the ~160 callers that pass no
 * resolver. That is what lets the backend `message` be a plain fallback
 * instead of a word-for-word copy of he.json (one home for the text).
 *
 * Discrimination: against the code before this change, the "no resolver
 * passed" cases fail (detailToMessage returned the backend fallback). The
 * "unregistered" and "unknown code" cases pass on both versions: controls.
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import ApiErrorCopyBridge from "@/components/ApiErrorCopyBridge";
import { detailToMessage, registerApiErrorResolver } from "@/lib/errors";

const messages = {
  error: {
    api: {
      slot_full: "{count, plural, one {נשאר מקום אחד} other {נשארו # מקומות}}",
    },
  },
};
const fullDetail = (count) => ({
  code: "slot_full",
  message: "אין מספיק מקומות",
  params: { count },
});

function mountBridge() {
  render(
    <NextIntlClientProvider locale="he" messages={messages}>
      <ApiErrorCopyBridge />
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  registerApiErrorResolver(undefined);
});

describe("ApiErrorCopyBridge", () => {
  it("renders he.json for a caller that passes no resolver, plural included", () => {
    mountBridge();
    expect(detailToMessage(fullDetail(1))).toBe("נשאר מקום אחד");
    expect(detailToMessage(fullDetail(3))).toBe("נשארו 3 מקומות");
  });

  it("falls back to the backend message for a code with no key", () => {
    mountBridge();
    expect(detailToMessage({ code: "no_such_code", message: "גיבוי" })).toBe("גיבוי");
  });

  it("without the bridge, the backend fallback is shown (control)", () => {
    expect(detailToMessage(fullDetail(3))).toBe("אין מספיק מקומות");
  });

  it("an explicit resolver still wins over the registered one", () => {
    mountBridge();
    expect(detailToMessage(fullDetail(3), () => "מקומי")).toBe("מקומי");
  });

  it("unmounting clears the resolver", () => {
    mountBridge();
    cleanup();
    expect(detailToMessage(fullDetail(3))).toBe("אין מספיק מקומות");
  });
});
