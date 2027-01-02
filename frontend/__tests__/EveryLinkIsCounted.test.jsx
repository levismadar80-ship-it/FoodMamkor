/* eslint-disable design-system/no-html-anchor, security/detect-unsafe-regex, no-restricted-syntax -- a stand-in link, a pattern over our own files, and a read of what was saved */
/**
 * MEH-4467 — a link that brings a business a customer, or us a business, says
 * so. A sweep on 24/12 found seven links to the sign-up form and two contact
 * links (a pickup point's phone, «לא מגיעים לעיר שלי») that nothing counted,
 * so the numbers an owner reads were short. The first two tests hold the
 * whole kind; they read source, because a missing call has no behaviour to
 * run. The rest click the real components.
 *
 * What the source tests cannot see: an address put together in pieces, and a
 * file that counts one of its two links.
 */
import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const trackEvent = vi.fn();
vi.mock("@/lib/analytics", () => ({ trackEvent: (...a) => trackEvent(...a) }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ children, ...p }) => <a {...p}>{children}</a> }));

import CoverageRequestCta from "@/components/CoverageRequestCta";
import JoinLink from "@/components/join/JoinLink";
import { trackContactClick, trackProducerView } from "@/lib/contact-tracking";
import { setViewer } from "@/lib/viewer";

const ROOT = path.resolve(__dirname, "..");
const files = ["app", "components"].flatMap((d) =>
  fs.readdirSync(path.join(ROOT, d), { recursive: true }).map((f) => `${d}/${f}`),
).filter((f) => /\.jsx?$/.test(f));
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const visitorFile = (f) => !/\/admin\/|\/dashboard\/|\/dev\/|global-error/.test(f);

describe("the source", () => {
  // The dashboard's «this is for businesses» screen for a signed-in customer:
  // a dead end she reached by address, drawn by the shared EmptyState.
  const NOT_COUNTED = ["app/[locale]/producer/dashboard/DashboardLayoutClient.jsx"];

  it("every link to the business sign-up form names where it stands", () => {
    const bare = [];
    let seen = 0;
    for (const f of files) {
      if (NOT_COUNTED.includes(f)) continue;
      const src = read(f);
      for (const m of src.matchAll(/(?:href|ctaHref)=\{?["'`]\/register\/producer(?:\?[^"'`]*)?["'`]|linkTo\(\s*["'`]\/register\/producer/g)) {
        seen += 1;
        const open = src.lastIndexOf("<", m.index);
        const tag = src.slice(open, src.indexOf(">", m.index + m[0].length));
        if (/^<(?:Link|a)\b/.test(tag) || !/\b(?:placement|trackPlacement|ctaPlacement)=/.test(tag)) bare.push(`${f}: ${m[0]}`);
      }
    }
    expect(seen).toBeGreaterThan(10);
    expect(bare).toEqual([]);
  });

  it("the account sheet's row, whose address comes from the nav list, is counted too", () => {
    const named = fs.readdirSync(path.join(ROOT, "lib")).filter((f) => /\.js$/.test(f) && /href: "\/register\/producer/.test(read(`lib/${f}`)));
    expect(named).toEqual(["nav-registry.js"]);
    const users = files.filter((f) => /row\("registerProducer"\)\.item\.href/.test(read(f)));
    expect(users).toEqual(["components/AccountSheet.jsx"]);
    expect(read(users[0])).toMatch(/<JoinLink href=\{row\("registerProducer"\)\.item\.href\} placement="/);
  });

  // file → why its phone or WhatsApp link is not a customer contacting a business
  const OTHER_LINKS = {
    "components/ui/ShareCodeButton.jsx": "she sends the pickup code to someone she knows",
    "components/ShareMessageActions.jsx": "sharing a ready message",
    "components/join/PresenceActions.jsx": "sharing her own score",
    "components/surprise/LikedCards.jsx": "she sends her list of cards to someone she knows",
    "app/[locale]/order/handover/HandoverListClient.jsx": "who hands the orders over calls the customers",
    "components/RegistrationsList.jsx": "the owner calls the people who signed up",
  };

  it("every phone or WhatsApp link a visitor gets reports the contact", () => {
    const links = files.filter((f) => visitorFile(f) && /\b(?:getWhatsAppHref|telHref)\(/.test(read(f)));
    expect(links.length).toBeGreaterThan(5);
    const silent = links.filter((f) => !OTHER_LINKS[f] && !/from "@\/lib\/contact-tracking"/.test(read(f)));
    expect(silent).toEqual([]);
    expect(Object.keys(OTHER_LINKS).filter((f) => !links.includes(f)), "stale exceptions").toEqual([]);
  });
});

const sent = (name) => trackEvent.mock.calls.filter((c) => c[0] === name).map((c) => c[1]);

beforeEach(() => {
  localStorage.clear();
  trackEvent.mockReset();
  globalThis.fetch = vi.fn(() => Promise.resolve({ ok: true }));
  setViewer(null);
});

describe("the clicks", () => {
  it("«not reaching my city» is a WhatsApp contact, and opens the first review", () => {
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <CoverageRequestCta producer={{ id: "p1", phone: "0521234567", coverage_cta_enabled: true }} city="חיפה" />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByTestId("coverage-request-link"));
    expect(sent("contact_clicked")).toEqual([{ channel: "whatsapp" }]);
    expect(localStorage.getItem("wa_clicked_p1")).toBe("1");
  });

  it.each([[null, 1], [{ role: "consumer" }, 1], [{ role: "producer" }, 0], [{ role: "admin" }, 0]])(
    "a join link pressed by %o is counted %i time(s)",
    (who, times) => {
      setViewer(who);
      render(<JoinLink href="/register/producer" placement="x">join</JoinLink>);
      fireEvent.click(screen.getByText("join"));
      expect(sent("join_cta_clicked")).toHaveLength(times);
    },
  );
});

describe("an owner and an admin are not visitors", () => {
  const view = { from: "home", entry: expect.any(String) };

  it.each([
    [{ role: "producer", producer_id: "p1" }, 0],
    [{ role: "admin" }, 0],
    [{ role: "producer", producer_id: "p2" }, 1],
    [{ role: "consumer" }, 1],
    [null, 1],
  ])("%o is counted %i time(s)", (who, times) => {
    setViewer(who);
    trackProducerView("p1", "home");
    trackContactClick("p1", "phone");
    expect(sent("business_page_viewed")).toEqual(Array(times).fill(view));
    expect(sent("contact_clicked")).toEqual(Array(times).fill({ channel: "phone" }));
  });

  it("a guest is counted at once, before the session check ends", () => {
    setViewer(undefined);
    trackProducerView("p1", "home");
    expect(sent("business_page_viewed")).toEqual([view]);
  });

  it.each([[{ role: "admin" }, 0], [{ role: "consumer" }, 1]])(
    "with a session, a view and a tap wait until it is read: %o, %i",
    (who, times) => {
      localStorage.setItem("token", "t");
      setViewer(undefined);
      trackProducerView("p1", "home");
      trackContactClick("p1", "phone");
      expect(trackEvent).not.toHaveBeenCalled();
      setViewer(who);
      setViewer(who);
      expect(trackEvent.mock.calls.map((c) => c[0])).toEqual(times ? ["business_page_viewed", "contact_clicked"] : []);
    },
  );
});
