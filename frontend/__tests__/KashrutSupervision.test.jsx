/**
 * MEH-4467 «מי משגיח»: a business with no rabbinate certificate never reads as
 * kosher anywhere a supervising body is named (Kashrut (Prohibition of Deceit)
 * Law 1983, section 3), and one with a certificate gets the name beside it.
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

import api from "@/lib/api";
import DiscoveryAppliedFilters, { AppliedFiltersNote } from "@/components/DiscoveryAppliedFilters";
import KashrutBadgeStrip from "@/components/KashrutBadgeStrip";
import { SupervisedBy, SupervisionSentence } from "@/components/KashrutSupervision";
import { KashrutCard, SupervisorCard } from "@/app/[locale]/producer/dashboard/edit/cards";
import { supervisorAxisKey } from "@/lib/filter-taxonomy";

const wrap = (ui) =>
  render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{ui}</NextIntlClientProvider>);

const alone = (bodies) => {
  wrap(<SupervisionSentence supervision={{ bodies, kosher_shown: false }} />);
  return screen.getByTestId("producer-header-supervision").textContent;
};
const landa = { code: "sup-landa", name: "הרב לנדא" };
const yosef = { code: "sup-beit-yosef", name: "בד״ץ בית יוסף" };

afterEach(cleanup);

describe("the words on the business page", () => {
  it("no rabbinate certificate: a private body, and no certificate, and never «כשר»", () => {
    const text = alone([landa]);
    expect(text).toBe("בפיקוח הרב לנדא, גוף פרטי. לבית העסק אין תעודת הכשר מהרבנות הראשית.");
    // «תעודת הכשר» is the document it does not have; the claim word never stands alone.
    expect(text.replace("תעודת הכשר", "")).not.toMatch(/כשר/);
  });

  it("two bodies, one of them typed by the owner", () => {
    const text = alone([landa, { code: "sup-other", name: "בד״ץ מקומי" }]);
    expect(text).toMatch(/^בפיקוח הרב לנדא ו.*בד״ץ מקומי, גופים פרטיים\. /);
  });

  it("with a rabbinate certificate: only who supervises, for the end of the kosher line", () => {
    wrap(<SupervisedBy supervision={{ bodies: [yosef], kosher_shown: true }} />);
    expect(screen.getByTestId("kashrut-supervised-by").textContent).toBe("בהשגחת בד״ץ בית יוסף");
  });
});

describe("the kosher line with a named body", () => {
  const line = (props) => {
    wrap(<KashrutBadgeStrip variant="quiet" verified_at="2026-01-01T00:00:00" badges={["rabanut", "badatz"]} supervision={{ bodies: [yosef], kosher_shown: true }} producerId="1" {...props} />);
    return screen.getByTestId("kashrut-quiet-line").textContent;
  };
  it("the name replaces the bare «בד״ץ» label", () => {
    expect(line()).toBe("כשר מרבנות · בהשגחת בד״ץ בית יוסף");
  });
  it("«בד״ץ» stays when it opens a certificate, when it is the only label, and when nobody is named", () => {
    expect(line({ certs: [{ badge_code: "badatz" }] })).toContain("· בד״ץ");
    cleanup();
    expect(line({ badges: ["badatz"] })).toMatch(/^בד״ץ/);
    cleanup();
    expect(line({ supervision: null })).toBe("כשר מרבנות · בד״ץ");
  });
});

describe("the note beside a picked body", () => {
  const show = (keys) =>
    wrap(<>
      <DiscoveryAppliedFilters chips={keys.map((key) => ({ key }))} onRemove={() => {}} pillTestId={(k) => `pill-${k}`} />
      <AppliedFiltersNote applied={keys.map((key) => ({ key }))} />
    </>);
  it("is there for a supervising body and absent for every other filter", () => {
    show(["vegan", supervisorAxisKey("sup-landa")]);
    expect(screen.getByTestId("supervisor-filter-note").textContent).toBe(he.kashrut.supervision.filter_note);
    expect(screen.getByTestId("pill-supervisor_landa").textContent).toContain("הרב לנדא");
    cleanup();
    show(["vegan", "kosher"]);
    expect(screen.queryByTestId("supervisor-filter-note")).toBeNull();
  });
});

describe("the owner's card", () => {
  const row = (over) => ({
    id: "r1", badge_code: "sup-other", supervisor_name: "בד״ץ א", cert_url: "x", status: "approved",
    notes: null, expires_on: "2999-01-01", created_at: "2026-12-01T10:00:00", ...over,
  });
  beforeEach(() => {
    api.get.mockReset().mockResolvedValue({ data: [] });
    api.post.mockReset().mockResolvedValue({ data: {} });
  });

  it("asks for a name only for a body off the list, and will not send without one", async () => {
    wrap(<SupervisorCard />);
    const pick = await screen.findByTestId("supervisors-badge-select");
    fireEvent.change(pick, { target: { value: "sup-landa" } });
    expect(screen.queryByTestId("supervisors-body-name")).toBeNull();
    fireEvent.change(pick, { target: { value: "sup-other" } });
    expect(screen.getByTestId("supervisors-body-name")).toBeRequired();
    fireEvent.click(screen.getByRole("button", { name: he.dashboard.producer.kashrut.submit_cta }));
    expect(screen.getByText(he.dashboard.producer.supervisors.name_hint)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("two typed bodies are two rows; the older request of one body is history", async () => {
    api.get.mockResolvedValue({
      data: [
        row({}),
        row({ id: "r2", supervisor_name: "בד״ץ ב", created_at: "2026-12-02T10:00:00" }),
        row({ id: "r3", status: "rejected", expires_on: null, created_at: "2026-11-01T10:00:00" }),
      ],
    });
    wrap(<SupervisorCard />);
    expect(await screen.findByTestId("supervisors-requests")).toBeInTheDocument();
    const items = within(screen.getByTestId("supervisors-requests")).getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toHaveLength(2);
    expect(items[0]).toContain("בד״ץ א");
    expect(items[1]).toContain("בד״ץ ב");
  });

  it("the kosher card no longer offers a bare «בד״ץ»", async () => {
    wrap(<KashrutCard profile={{ kashrut_badges: [] }} />);
    const values = [...(await screen.findByTestId("kashrut-badge-select")).options].map((o) => o.value);
    expect(values).toContain("rabanut");
    expect(values).not.toContain("badatz");
  });
});
