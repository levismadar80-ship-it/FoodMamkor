/**
 * MEH-4195 — a pickup point's own WhatsApp group («קבוצת וואטסאפ»), from
 * `location.pickup_group_url` (the API reads it out of «הוראות איסוף»), on the
 * business page (DeliveryBlock) and on the phone map's picked card. States:
 * no group → no link; a group on an exact point → link + the note without the
 * URL; a group on an approximate point (no note sent) → link only.
 * Rendered with the real he.json.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/i18n/navigation", () => ({
  // eslint-disable-next-line design-system/no-html-anchor -- a test double of the router Link
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock("@/components/DeliveryChecker", () => ({ default: () => null }));

import DeliveryBlock from "@/components/DeliveryBlock";
import MapPickupPointPanel from "@/app/[locale]/map/components/MapPickupPointPanel";
import { pickupNoteText } from "@/lib/pickup-note-link";
import { trackContactClick } from "@/lib/contact-tracking";

vi.mock("@/lib/contact-tracking", () => ({ trackContactClick: vi.fn() }));

const GROUP = "https://chat.whatsapp.com/G9vHskqzSJFEL66GlMrryN";
const producer = { id: "7e57a6f0-0000-4000-8000-000000000007", slug: "petel", name: "פטל ישראלי" };
const point = (over = {}) => ({
  kind: "pickup",
  label: "מרכז טבעון",
  city: "קריית טבעון",
  lat: 32.72,
  lng: 35.12,
  precision: "exact",
  pickup_days: ["חמישי"],
  pickup_note: `איסוף בחניה. קבוצה: ${GROUP}`,
  pickup_group_url: GROUP,
  ...over,
});

const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem" onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );

describe("pickupNoteText", () => {
  it("removes the invite and the punctuation it leaves behind", () => {
    expect(pickupNoteText(`איסוף בחניה. קבוצה: ${GROUP}`, GROUP)).toBe("איסוף בחניה. קבוצה");
    expect(pickupNoteText(GROUP, GROUP)).toBe("");
  });
  it("leaves the note as written when there is no invite, or it is not in the note", () => {
    expect(pickupNoteText("איסוף בחניה", null)).toBe("איסוף בחניה");
    expect(pickupNoteText("איסוף בחניה", GROUP)).toBe("איסוף בחניה");
    expect(pickupNoteText(null, GROUP)).toBe("");
  });
});

describe("DeliveryBlock pickup rows", () => {
  const rows = (locations) =>
    wrap(<DeliveryBlock nationwide={false} areas={[]} part="pickup" producer={{ ...producer, locations }} />);

  it("one link per point that has a group, none for a point without one", () => {
    rows([point(), point({ label: "אבן יהודה", city: "אבן יהודה", pickup_note: null, pickup_group_url: null })]);
    const links = screen.getAllByTestId("pickup-group-link");
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe(GROUP);
    expect(links[0].getAttribute("target")).toBe("_blank");
    expect(links[0].getAttribute("rel")).toContain("noopener");
    expect(links[0].textContent).toBe(he.producer.detail.contact_card.aria.whatsapp_group_chat);
    fireEvent.click(links[0]);
    expect(trackContactClick).toHaveBeenCalledWith(producer.id, "whatsapp_group");
  });

  it("a channel reads «ערוץ וואטסאפ», not «קבוצה»", () => {
    rows([point({ pickup_note: null, pickup_group_url: "https://whatsapp.com/channel/0029VaABCDEFGHIJ1234" })]);
    expect(screen.getByTestId("pickup-group-link").textContent).toBe(he.producer.detail.contact_card.aria.whatsapp_channel);
  });

  it("an approximate point (its note withheld) still links its group", () => {
    rows([point({ precision: "approximate", pickup_note: null })]);
    expect(screen.getByTestId("pickup-group-link").getAttribute("href")).toBe(GROUP);
  });
});

describe("MapPickupPointPanel", () => {
  const show = (location) => wrap(<MapPickupPointPanel producer={producer} location={location} />);

  it("the note without the URL, and the group as its own link", () => {
    show(point());
    expect(screen.getByTestId("map-pickup-note").textContent).toBe("איסוף בחניה. קבוצה");
    expect(screen.getByTestId("pickup-group-link").getAttribute("href")).toBe(GROUP);
  });

  it("an approximate point: no note, the group link", () => {
    show(point({ precision: "approximate", pickup_note: null }));
    expect(screen.queryByTestId("map-pickup-note")).toBeNull();
    expect(screen.getByTestId("pickup-group-link").getAttribute("href")).toBe(GROUP);
  });

  it("a point without a group: the note as written, no link", () => {
    show(point({ pickup_note: "איסוף בחניה", pickup_group_url: null }));
    expect(screen.getByTestId("map-pickup-note").textContent).toBe("איסוף בחניה");
    expect(screen.queryByTestId("pickup-group-link")).toBeNull();
  });
});
