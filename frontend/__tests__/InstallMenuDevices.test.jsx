// Sapir 26/12: «חשבתי שהוספתי את הכפתור של הוסף לדף הבית תחת החשבון». The row
// is there in a browser tab on iPhone. It was missing on iPad (iPadOS Safari
// says «Macintosh») and inside Instagram or Facebook, where the steps cannot work.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import { InstallMenuAction } from "@/components/InstallPrompt";

const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const MAC = IPAD;
const IG_ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 Instagram 360.0.0.0 Android";
const IG_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 360.0.0.0";
const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";

function setDevice(ua, touchPoints = 0, standalone = false) {
  Object.defineProperty(navigator, "userAgent", { value: ua, configurable: true });
  Object.defineProperty(navigator, "maxTouchPoints", { value: touchPoints, configurable: true });
  Object.defineProperty(navigator, "platform", { value: /Macintosh/.test(ua) ? "MacIntel" : "", configurable: true });
  window.matchMedia = vi.fn().mockReturnValue({ matches: standalone });
}
function renderRow() {
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ul><InstallMenuAction /></ul>
    </NextIntlClientProvider>,
  );
}
const row = () => screen.queryByRole("button", { name: he.modals.install_prompt.title });

afterEach(cleanup);

describe("«מהמקור במסך הבית» in the account menu", () => {
  it("shows on an iPad, whose Safari names itself Macintosh", () => {
    setDevice(IPAD, 5);
    renderRow();
    fireEvent.click(row());
    expect(screen.getByRole("status").textContent).toContain("הוסף למסך הבית");
  });

  it("stays hidden on a Mac, which has no touch screen", () => {
    setDevice(MAC, 0);
    renderRow();
    expect(row()).toBeNull();
  });

  it("stays hidden in the installed app", () => {
    setDevice(IPAD, 5, true);
    renderRow();
    expect(row()).toBeNull();
  });

  it.each([["iPhone", IG_IPHONE], ["Android", IG_ANDROID]])("inside Instagram on %s says to open the browser first", (_, ua) => {
    setDevice(ua, 5);
    renderRow();
    fireEvent.click(row());
    expect(screen.getByRole("status").textContent).toBe(he.modals.install_prompt.in_app_instructions);
  });

  it("stays hidden in Android Chrome until the browser offers the install", () => {
    setDevice(ANDROID_CHROME, 5);
    renderRow();
    expect(row()).toBeNull();
  });
});
