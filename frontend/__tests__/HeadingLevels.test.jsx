/* eslint-disable design-system/no-html-heading, design-system/no-html-anchor -- bare stand-ins; the test is about the levels */
/**
 * MEH-4467 — headings go down one level at a time. A list of business cards
 * (h3 names) stood right under the page's h1 on every list page, and a guide's
 * parts were h3 under its h1, so moving by heading skipped a level.
 * The rendered pages are checked in e2e/flows/12-axe-a11y.spec.ts (axe
 * `heading-order`); these hold the pieces.
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { GuideBlocks } from "../components/GuideArticle.jsx";
import FormFillBox from "../components/FormFillBox.jsx";
import StatusPage from "../components/StatusPage.jsx";
import LandingListingPage from "../components/landing/LandingListingPage.jsx";

vi.mock("@/components/ProducerCard", () => ({ default: ({ producer }) => <h3>{producer.name}</h3> }));
vi.mock("@/components/Breadcrumb", () => ({ default: () => null }));
vi.mock("@/components/ui/BackLink", () => ({ default: () => null }));
vi.mock("@/components/landing/LandingChipNav", () => ({ default: () => null }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ children, ...p }) => <a {...p}>{children}</a>, useRouter: () => ({}), usePathname: () => "/" }));

const levels = () => screen.getAllByRole("heading").map((h) => Number(h.tagName[1]));
const skips = (ls) => ls.filter((l, i) => l > (ls[i - 1] ?? 0) + 1);
const page = (ui) => render(<NextIntlClientProvider locale="he" messages={he}>{ui}</NextIntlClientProvider>);

describe("headings do not skip a level", () => {
  it("a list page: title, list, business", () => {
    page(
      <LandingListingPage jsonLd={null} heading="לחם" countLine="" hubLabel="" backLabel="" items={[{ id: "1", name: "מאפייה" }]} referrer="x" chipGroups={[]} />,
    );
    expect(levels()).toEqual([1, 2, 3]);
  });

  it("a guide whose parts are h3 blocks: they are second level", () => {
    page(<><h1>מדריך</h1><GuideBlocks blocks={[{ type: "h3", text: "א" }, { type: "p", text: "ב" }, { type: "h3", text: "ג" }]} /></>);
    expect(levels()).toEqual([1, 2, 2]);
  });

  it("a guide with h2 parts keeps its h3 blocks under them", () => {
    page(<><h1>מדריך</h1><GuideBlocks blocks={[{ type: "h3", text: "0" }, { type: "h2", text: "א" }, { type: "h3", text: "ב" }]} /></>);
    expect(levels()).toEqual([1, 2, 2, 3]);
    expect(skips(levels())).toEqual([]);
  });

  it("the «fill from a post» box of a form is right under the page's title", () => {
    page(<><h1>אירוע חדש</h1><FormFillBox form="event" title="מילוי מפוסט" intro="" onDraft={() => {}} /></>);
    expect(levels()).toEqual([1, 2]);
  });

  it("a status page with one sentence and no title: the sentence is the page's heading", () => {
    page(<StatusPage body="הקישור כבר לא בתוקף" bodyRole="alert" />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("הקישור כבר לא בתוקף");
    expect(screen.getByRole("alert")).toHaveTextContent("הקישור כבר לא בתוקף");
  });

  it("a status page with a title keeps one heading", () => {
    page(<StatusPage title="לא נמצא" body="הדף הזה לא קיים" />);
    expect(screen.getAllByRole("heading")).toHaveLength(1);
  });
});
