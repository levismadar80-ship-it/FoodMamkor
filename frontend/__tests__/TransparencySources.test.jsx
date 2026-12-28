import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";
import { BADGE_CONFIG } from "@/lib/badges";
import { useBadgeCopy } from "@/lib/use-badge-copy";

/**
 * MEH-4459 (Sapir 08/12, approved word for word): claims an owner may doubt
 * carry their evidence. The kosher badge names the day our team checked the
 * certificate; the /join answers that say Google or ChatGPT find the page link
 * to the source that explains how.
 */

function KosherProbe({ producer, viaMap = false }) {
  const withCopy = useBadgeCopy();
  const b = viaMap ? [BADGE_CONFIG.kosher].map(withCopy)[0] : withCopy(BADGE_CONFIG.kosher, { producer, now: new Date() });
  return <p data-testid="probe">{b.tooltip}</p>;
}

const renderHe = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      {ui}
    </NextIntlClientProvider>,
  );

describe("kosher badge: the date the certificate was checked (MEH-4459)", () => {
  it("shows the check date when the admin stamped one", () => {
    renderHe(<KosherProbe producer={{ kashrut_verified_at: "2026-11-03T10:00:00Z" }} />);
    expect(screen.getByTestId("probe").textContent).toBe(
      "בית העסק הציג תעודת כשרות. צוות מהמקור בדק את התעודה בתאריך 03.11.2026.",
    );
  });

  it("keeps the undated tooltip without a stamp", () => {
    renderHe(<KosherProbe producer={{ kashrut_verified_at: null }} />);
    expect(screen.getByTestId("probe").textContent).toBe(he.badges.kosher.tooltip);
  });

  it("never dates an expired certificate", () => {
    renderHe(<KosherProbe producer={{ kashrut_verified_at: "2025-01-01T10:00:00Z", kashrut_expires_at: "2025-06-01T00:00:00" }} />);
    expect(screen.getByTestId("probe").textContent).toBe(he.badges.kosher.tooltip);
  });

  it("an index passed by .map(withCopy) is not read as a producer", () => {
    renderHe(<KosherProbe viaMap />);
    expect(screen.getByTestId("probe").textContent).toBe(he.badges.kosher.tooltip);
  });
});
