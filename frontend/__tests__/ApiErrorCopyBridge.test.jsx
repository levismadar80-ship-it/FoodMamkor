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
import { render } from "@testing-library/react";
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
const MANY = 3;
const fullDetail = (count) => ({
  code: "slot_full",
  message: "אין מספיק מקומות",
  params: { count },
});

function mountBridge() {
  return render(
    <NextIntlClientProvider locale="he" messages={messages}>
      <ApiErrorCopyBridge />
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  registerApiErrorResolver(null);
});

describe("ApiErrorCopyBridge", () => {
  it("renders he.json for a caller that passes no resolver, plural included", () => {
    mountBridge();
    expect(detailToMessage(fullDetail(1))).toBe("נשאר מקום אחד");
    expect(detailToMessage(fullDetail(MANY))).toBe("נשארו 3 מקומות");
  });

  it("falls back instead of displaying the existing key when legacy params are missing", () => {
    mountBridge();
    const legacyDetail = { code: "slot_full", message: "אין מספיק מקומות" };
    expect(detailToMessage(legacyDetail)).toBe(legacyDetail.message);
    expect(detailToMessage({ code: legacyDetail.code })).toBeNull();
    expect(detailToMessage("גיבוי ישן")).toBe("גיבוי ישן");
  });

  it("falls back to the backend message for a code with no key", () => {
    mountBridge();
    expect(detailToMessage({ code: "no_such_code", message: "גיבוי" })).toBe("גיבוי");
  });

  it("without the bridge, the backend fallback is shown (control)", () => {
    expect(detailToMessage(fullDetail(MANY))).toBe("אין מספיק מקומות");
  });

  it("an explicit resolver still wins over the registered one", () => {
    mountBridge();
    expect(detailToMessage(fullDetail(MANY), () => "מקומי")).toBe("מקומי");
  });

  it("unmounting clears the resolver", () => {
    const { unmount } = mountBridge();
    unmount();
    expect(detailToMessage(fullDetail(MANY))).toBe("אין מספיק מקומות");
  });
});
