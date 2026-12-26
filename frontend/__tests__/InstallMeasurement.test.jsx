// MEH-4793: what we count about installing the site on a phone.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";

const trackEvent = vi.hoisted(() => vi.fn());
vi.mock("@/lib/analytics", () => ({ trackEvent }));

import { setCookieConsent } from "@/lib/cookie-consent";
import InstallPrompt, { InstallMenuAction } from "@/components/InstallPrompt";

const ui = () => render(
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
    <InstallPrompt />
    <ul><InstallMenuAction /></ul>
  </NextIntlClientProvider>,
);
const row = () => screen.getByRole("button", { name: he.modals.install_prompt.title });

describe("install measurement", () => {
  beforeEach(() => { trackEvent.mockReset(); sessionStorage.clear(); setCookieConsent("all"); });
  afterEach(() => { delete navigator.userAgent; delete navigator.standalone; });

  it("Chrome: the click, the answer and the install", async () => {
    ui();
    const event = Object.assign(new Event("beforeinstallprompt"), {
      prompt: vi.fn(async () => {}), userChoice: Promise.resolve({ outcome: "accepted" }),
    });
    act(() => { window.dispatchEvent(event); });
    fireEvent.click(row());
    expect(trackEvent).toHaveBeenCalledWith("install_row_clicked", { way: "browser_prompt" });
    await waitFor(() => expect(trackEvent).toHaveBeenCalledWith("install_prompt_answered", { outcome: "accepted" }));
    act(() => { window.dispatchEvent(new Event("appinstalled")); });
    expect(trackEvent).toHaveBeenCalledWith("app_installed");
  });

  it("iPhone: opening the steps counts, closing them does not", () => {
    Object.defineProperty(navigator, "userAgent", { configurable: true, value: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" });
    ui();
    fireEvent.click(row());
    fireEvent.click(row());
    expect(trackEvent.mock.calls).toEqual([["install_row_clicked", { way: "ios_steps" }]]);
  });

  it("an open from the icon waits for cookie consent, then counts", () => {
    localStorage.clear();
    Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
    ui();
    expect(trackEvent).not.toHaveBeenCalled();
    expect(sessionStorage).toHaveLength(0);
    act(() => { setCookieConsent("all"); });
    expect(trackEvent.mock.calls).toEqual([["app_opened_from_icon"]]);
  });

  it("an open from the icon counts once a session; a browser tab does not", () => {
    ui().unmount();
    expect(trackEvent).not.toHaveBeenCalled();
    Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
    ui().unmount();
    ui();
    expect(trackEvent.mock.calls).toEqual([["app_opened_from_icon"]]);
  });
});
