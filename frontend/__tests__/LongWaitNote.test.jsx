/**
 * MEH-4316 — long work says how long it can take, and counts what can be counted.
 * Matrix: before / during / after the work × one request / several, on every
 * screen that shows the line; the photo counter with 1 and with many photos;
 * and the limits that make «עד דקה» true.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import api from "@/lib/api";
import FormFillBox from "@/components/FormFillBox";
import MenuImport from "@/components/MenuImport";
import PricingAiFill from "@/components/pricing/PricingAiFill";
import PresenceOpening from "@/components/join/PresenceOpening";
import ImportOpener from "@/app/[locale]/register/producer/steps/ImportOpener";
import FaqFromSite from "@/app/[locale]/producer/dashboard/edit/cards/FaqFromSite";
import { ImagesCard } from "@/app/[locale]/producer/dashboard/edit/cards";
import { SITE_SCAN_TIMEOUT_MS } from "@/lib/presence-read";

vi.unmock("next-intl");
// eslint-disable-next-line design-system/no-html-anchor -- test stand-in for next-intl's Link
vi.mock("@/i18n/navigation", () => ({ Link: ({ children, href, ...p }) => <a href={href} {...p}>{children}</a> }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("@/lib/menu-image", () => ({ shrinkMenuImage: async (f) => f }));

const W = he.long_wait;
const tWait = createTranslator({ locale: "he", messages: he, namespace: "long_wait" });
const tImages = createTranslator({ locale: "he", messages: he, namespace: "dashboard.producer.images" });
const shots = (n) => Array.from({ length: n }, (_, i) => new File(["x"], `s${i}.png`, { type: "image/png" }));
const show = (ui) => render(<NextIntlClientProvider locale="he" messages={he} onError={() => {}}>{ui}</NextIntlClientProvider>);
const note = () => screen.queryByTestId("long-wait-note");

/** Every request waits until the test answers it. */
let answers;
const answer = (data) => act(async () => { answers.shift()({ data }); });
/** The press led to a request, which now waits. */
const asked = () => waitFor(() => expect(answers).toHaveLength(1));
const pick = (el, n) => { fireEvent.change(el, { target: { files: shots(n) } }); return asked(); };
/** The menu row opens first; its file input is inside. */
const menuInput = () => {
  if (!screen.queryByTestId("menu-panel")) fireEvent.click(screen.getByTestId("menu-entry"));
  return screen.getByTestId("menu-file-input");
};
const press = (testId) => { fireEvent.click(screen.getByTestId(testId)); return asked(); };

beforeEach(() => {
  vi.clearAllMocks();
  answers = [];
  api.post.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
  api.put.mockResolvedValue({ data: {} });
});

describe("the line under the button", () => {
  it("menu, one request: only while reading, and says «up to a minute»", async () => {
    show(<MenuImport productCount={0} onPublished={vi.fn()} />);
    expect(note()).toBeNull();
    await pick(menuInput(), 2);
    expect(note()).toHaveTextContent(W.minute);
    await answer({ rows: [] });
    expect(note()).toBeNull();
  });

  it("menu, three requests: counts the parts, and the minute is for each part", async () => {
    show(<MenuImport productCount={0} onPublished={vi.fn()} />);
    fireEvent.click(screen.getByTestId("wolt-entry"));
    await pick(screen.getByTestId("wolt-file-input"), 12);
    for (const n of [1, 2, 3]) {
      const part = tWait("reading_part", { n, total: 3 });
      // The open panel's own button, and only it.
      expect(screen.getAllByRole("button", { name: part })).toHaveLength(1);
      expect(note()).toHaveTextContent(`${part} ${W.each_part}`);
      await answer({ rows: [] });
    }
    expect(note()).toBeNull();
    // A small read after a big one starts clean.
    await pick(menuInput(), 1);
    expect(note()).toHaveTextContent(W.minute);
  });

  const opener = (screenName) => show(
    <ImportOpener screen={screenName} goTo={vi.fn()} typed={{ url: "bakery.example.com", consentedAt: "2026-12-27" }}
      setTyped={vi.fn()} read={null} setRead={vi.fn()} onApply={vi.fn()} onSkip={vi.fn()} />,
  );

  it("sign-up, a site: shown while scanning, and a slow site is not cut at 15 s", async () => {
    opener("link");
    expect(note()).toBeNull();
    await press("import-scan");
    expect(note()).toHaveTextContent(W.minute);
    expect(api.post.mock.calls[0][2].timeout).toBe(SITE_SCAN_TIMEOUT_MS);
    await answer({ ok: false });
    expect(note()).toBeNull();
  });

  it("sign-up, a menu file and Wolt screenshots", async () => {
    const { unmount } = opener("menu");
    await pick(screen.getByTestId("import-file"), 1);
    expect(note()).toHaveTextContent(W.minute);
    unmount();
    answers = [];
    opener("wolt");
    await pick(screen.getByTestId("import-wolt-file"), 7);
    expect(screen.getByTestId("import-wolt-pick")).toHaveTextContent(tWait("reading_part", { n: 1, total: 2 }));
    expect(note()).toHaveTextContent(W.each_part);
  });

  it("the presence check: only when it reads a site", async () => {
    show(<PresenceOpening quiet={false} onStart={vi.fn()}
      last={{ places: ["site"], url: "https://bakery.example.com", owner: true, name: "", suggested: {}, origin: {}, failed: "site" }} />);
    expect(note()).toBeNull();
    await press("presence-start");
    expect(note()).toHaveTextContent(W.minute);
    expect(api.post.mock.calls[0][2].timeout).toBe(SITE_SCAN_TIMEOUT_MS);
  });

  it("a photo of a post, in the fill box and in the price calculator", async () => {
    const { unmount } = show(<FormFillBox form="event" title="x" intro="x" photo onDraft={vi.fn()} />);
    expect(note()).toBeNull();
    await pick(screen.getByTestId("form-fill-event-photo-input"), 1);
    expect(note()).toHaveTextContent(W.minute);
    unmount();
    answers = [];
    show(<PricingAiFill t={createTranslator({ locale: "he", messages: he, namespace: "pricing_calculator" })} now={{}} onDraft={vi.fn()} />);
    expect(note()).toBeNull();
    await pick(screen.getByTestId("pricing-ai-photo-input"), 1);
    expect(note()).toHaveTextContent(W.minute);
  });

  it("questions from the site", async () => {
    show(<FaqFromSite taken={[]} locked={false} onPick={vi.fn()} />);
    expect(note()).toBeNull();
    await press("faq-from-site-read");
    expect(note()).toHaveTextContent(W.minute);
    // Words on the button, so the «still working» toast of a bare spinner stays away.
    expect(screen.getByTestId("faq-from-site-read")).toHaveTextContent(W.reading_site);
    await answer({ status: "none", items: [] });
    expect(note()).toBeNull();
  });
});

describe("«up to a minute» is true", () => {
  it("every read behind the line is cut by 60 s", () => {
    const config = readFileSync("../backend/app/config.py", "utf8");
    expect(Number(config.match(/^AI_HTTP_TIMEOUT_S = ([\d.]+)/m)[1])).toBeLessThanOrEqual(60);
    expect(readFileSync("../backend/app/services/menu_reader.py", "utf8")).toContain("timeout_s=AI_HTTP_TIMEOUT_S, max_retries=0");
    // The server may spend 20 s on the site and more on its product list.
    expect(SITE_SCAN_TIMEOUT_MS).toBeGreaterThanOrEqual(45_000);
    expect(SITE_SCAN_TIMEOUT_MS).toBeLessThanOrEqual(60_000);
    const faq = readFileSync("app/[locale]/producer/dashboard/edit/cards/FaqFromSite.jsx", "utf8");
    expect(Number(faq.match(/READ_TIMEOUT_MS = (\d+)/)[1])).toBeLessThanOrEqual(60_000);
  });

  it("the English says the same", () => {
    expect(en.long_wait.minute).toContain("up to a minute");
    expect(en.long_wait.each_part).toContain("up to a minute");
  });
});

describe("the gallery counts its photos", () => {
  const zone = () => screen.getByTestId("images-dropzone");
  const mount = () => {
    show(<ImagesCard profile={{ images: [] }} onSave={vi.fn()} />);
    return screen.getByLabelText(he.dashboard.producer.images.add_cta, { exact: false });
  };

  it("one photo: the plain line, no «1 of 1»", async () => {
    await pick(mount(), 1);
    expect(zone()).toHaveTextContent(he.dashboard.producer.images.uploading);
    expect(zone()).not.toHaveTextContent("1");
  });

  it("three photos: 1, 2, 3 of 3, then the usual invitation", async () => {
    await pick(mount(), 3);
    for (const n of [1, 2, 3]) {
      await asked();
      expect(zone()).toHaveTextContent(tImages("uploading_of", { n, total: 3 }));
      await answer({ url: `https://cdn/${n}.jpg` });
    }
    await waitFor(() => expect(zone()).toHaveTextContent(he.dashboard.producer.images.add_cta));
  });
});
