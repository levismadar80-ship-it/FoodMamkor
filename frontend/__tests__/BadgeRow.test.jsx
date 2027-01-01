import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

// MEH-475 PR-C4a chunk 4b: mock next-intl per established precedent.
// MEH-76 chunk 4: the mock now covers the producer.badge tier keys and does
// simple {param} interpolation so the S12 tooltip strings stay assertable.
vi.mock("@/lib/use-badge-copy", async () => (await import("./helpers/he-badge-copy")).badgeCopyMock);
vi.mock("next-intl", () => ({
  useTranslations: () => (key, values = {}) => {
    const flat = {
      aria: "תגיות בית עסק",
      verified_label: "מאומת",
      verified_tooltip_license: "רישיון הוגש ונבדק בתאריך {date}",
      verified_tooltip_exemption: "אישור פטור הוגש ונבדק בתאריך {date}",
      // MEH-2216: cosmetics is no longer the null-tooltip branch.
      verified_tooltip_cosmetics: "רישום קוסמטיקה הוגש ונבדק בתאריך {date}",
      aria_verified: "בית עסק מאומת. {tooltip}",
      aria_verified_plain: "בית עסק מאומת",
    };
    let s = flat[key] ?? key;
    for (const [k, v] of Object.entries(values)) s = s.replaceAll(`{${k}}`, v);
    return s;
  },
}));

// MEH-1334: BadgeRow's hero popover links to /about#verification via the
// locale-aware Link — mock the wrapper directly (BottomNav.test precedent).
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));

import BadgeRow, { resolveCardLabel, spokenLabel, resolveBadgeLabel } from "@/components/BadgeRow";

// Live ADR-022 contract fields (MEH-762) — the S12 chip renders from these.
const VERIFIED_LICENSE = {
  verification_tier: "verified",
  verification_doc_type: "license",
  verified_at: "2026-06-05",
};

describe("BadgeRow", () => {
  it("renders nothing when the producer has no earned badges", () => {
    const { container } = render(
      <BadgeRow producer={{ verification_tier: null, products_count: 0 }} />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("renders one pill per earned badge", () => {
    render(
      <BadgeRow
        producer={{
          ...VERIFIED_LICENSE,
          is_recommended: true,
          days_since_created: 5,
        }}
      />,
    );
    expect(screen.getByText("מאומת")).toBeInTheDocument();
    expect(screen.getByText("בחירת העורכות")).toBeInTheDocument(); // MEH-1492 rename
    expect(screen.getByText("חדש")).toBeInTheDocument();
  });

  it("respects the limit prop (priority order)", () => {
    render(
      <BadgeRow
        limit={2}
        producer={{
          ...VERIFIED_LICENSE,
          is_recommended: true,
          days_since_created: 5,
          has_delivery: true,
          products_count: 10,
        }}
      />,
    );
    // This fixture earns no license badge (has_producer_license unset — the
    // "license" here is the verification DOC TYPE), so the top-2 stay
    // verified + recommended ("בחירת העורכות" after the MEH-1492 rename).
    expect(screen.getByText("מאומת")).toBeInTheDocument();
    expect(screen.getByText("בחירת העורכות")).toBeInTheDocument();
    expect(screen.queryByText("חדש")).not.toBeInTheDocument();
    expect(screen.queryByText("משלוח")).not.toBeInTheDocument();
  });

  // MEH-1846: this used to pass hideKeys={["products", "delivery"]} and assert
  // "מוצרים" was absent. After the products badge was removed that assertion
  // passed for a SECOND reason — the badge no longer exists — so it held
  // identically on a tree where hideKeys was broken. Narrowed to the one key
  // that still exercises the mechanism, and the absence assertion is now on a
  // badge the producer genuinely earns.
  it("hideKeys drops the named badge, keeps the rest (MEH-1124)", () => {
    render(
      <BadgeRow
        hideKeys={["delivery"]}
        producer={{ ...VERIFIED_LICENSE, has_delivery: true, products_count: 10 }}
      />,
    );
    expect(screen.getByText("מאומת")).toBeInTheDocument();
    expect(screen.queryByText("משלוח")).not.toBeInTheDocument();
  });

  describe("tooltip interaction", () => {
    // MEH-800: card-Link safety — tap on a chip inside a wrapping clickable
    // (the ProducerCard Link pattern) opens the popover, never navigates.
    it("chip tap inside a wrapping clickable does not bubble", () => {
      const parentClick = vi.fn();
      render(
         
        <div onClick={parentClick}>
          <BadgeRow producer={VERIFIED_LICENSE} />
        </div>,
      );
      fireEvent.click(screen.getByText("מאומת"));
      expect(screen.getByTestId("badge-tooltip-verified")).toBeInTheDocument();
      expect(parentClick).not.toHaveBeenCalled();
    });

    it("opens on click, closes on second click", () => {
      render(<BadgeRow producer={VERIFIED_LICENSE} />);
      const btn = screen.getByText("מאומת");
      expect(screen.queryByTestId("badge-tooltip-verified")).not.toBeInTheDocument();
      fireEvent.click(btn);
      expect(screen.getByTestId("badge-tooltip-verified")).toBeInTheDocument();
      fireEvent.click(btn);
      expect(screen.queryByTestId("badge-tooltip-verified")).not.toBeInTheDocument();
    });

    it("closes on outside click (mousedown on document body)", () => {
      render(<BadgeRow producer={VERIFIED_LICENSE} />);
      fireEvent.click(screen.getByText("מאומת"));
      expect(screen.getByTestId("badge-tooltip-verified")).toBeInTheDocument();
      fireEvent.mouseDown(document.body);
      expect(screen.queryByTestId("badge-tooltip-verified")).not.toBeInTheDocument();
    });

    it("closes on Escape", () => {
      render(<BadgeRow producer={VERIFIED_LICENSE} />);
      fireEvent.click(screen.getByText("מאומת"));
      expect(screen.getByTestId("badge-tooltip-verified")).toBeInTheDocument();
      fireEvent.keyDown(globalThis, { key: "Escape" });
      expect(screen.queryByTestId("badge-tooltip-verified")).not.toBeInTheDocument();
    });

    it("badge button has accessible aria-label", () => {
      render(<BadgeRow producer={VERIFIED_LICENSE} />);
      const btn = screen.getByRole("button", { name: /מאומת/ });
      expect(btn.getAttribute("aria-label")).toContain("מאומת");
      expect(btn.getAttribute("aria-label")).toMatch(/נבדק/);
    });
  });

  // MEH-76 chunk 4 — S12 tier states from the live ADR-022 contract.
  // MEH-1334 (CLARIFY c): the doc-date tooltip now lives ONLY on the card
  // surface — the hero popover shows the locked dateless copy. These assert
  // the date-bearing strings via surface="card" (getVerifiedTooltip owner).
  describe("S12 tier badge", () => {
    it("license tooltip carries the LTR-isolated d.m.yyyy date (card surface)", () => {
      render(<BadgeRow producer={VERIFIED_LICENSE} surface="card" />);
      fireEvent.click(screen.getByRole("button", { name: /מאומת/ }));
      const tip = screen.getByTestId("badge-tooltip-verified");
      expect(tip.textContent).toContain("רישיון הוגש ונבדק בתאריך");
      expect(tip.textContent).toContain("⁦5.6.2026⁩");
    });

    it("exemption doc type swaps the tooltip string (card surface)", () => {
      render(
        <BadgeRow
          producer={{ ...VERIFIED_LICENSE, verification_doc_type: "exemption" }}
          surface="card"
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: /מאומת/ }));
      expect(screen.getByTestId("badge-tooltip-verified").textContent).toContain(
        "אישור פטור",
      );
    });

    // MEH-2216: the case this ticket exists to close. Before it, a cosmetics
    // business got the gold seal on the card and tapping it opened NOTHING --
    // a trust claim with no stated scope, which after MEH-2213 was the only
    // licensing signal a reader saw. Asserts the rendered STRING and the
    // LTR-isolated date, not merely that a popover exists: a popover carrying
    // the wrong doc type's copy would pass a presence-only check.
    it("cosmetics doc type states its own scope on the card seal", () => {
      render(
        <BadgeRow
          producer={{ ...VERIFIED_LICENSE, verification_doc_type: "cosmetics" }}
          surface="card"
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: /מאומת/ }));
      const tip = screen.getByTestId("badge-tooltip-verified");
      expect(tip.textContent).toContain("רישום קוסמטיקה הוגש ונבדק בתאריך");
      expect(tip.textContent).toContain("⁦5.6.2026⁩");
      // must not inherit a sibling's document name -- the MEH-1843 failure
      expect(tip.textContent).not.toContain("רישיון");
      expect(tip.textContent).not.toContain("אישור פטור");
    });

    // MEH-1334: the hero seal ALWAYS opens the verification popover with the
    // LOCKED dateless copy (title + body + about-link) — the pre-existing
    // MEH-762 doc-date line was dropped from the hero surface (CLARIFY c).
    // Same content for every doc type; cosmetics included.
    // MEH-1840: the link target moved /about#verification → /about/process. The
    // assertion's SUBJECT changed (the canonical destination), not its strength —
    // it still pins an exact href, so a regression to the old target reds it.
    it("hero popover shows the locked dateless copy for license doc type", () => {
      render(<BadgeRow producer={VERIFIED_LICENSE} />);
      fireEvent.click(screen.getByText("מאומת"));
      const pop = screen.getByTestId("badge-tooltip-verified");
      expect(pop.querySelector('a[href="/about/process"]')).not.toBeNull();
      // the retargeted link must not leave the old destination behind
      expect(pop.querySelector('a[href="/about#verification"]')).toBeNull();
      // MEH-1843: exact key, not a substring — every per-doc-type key starts
      // with "verified_popover_body", so a loose match would pass no matter
      // which variant the component picked, including the wrong one.
      expect(pop.textContent).toContain("verified_popover_body_license");
      // the CARD-surface tooltip phrasing must not leak onto the hero surface
      expect(pop.textContent).not.toContain("הוגש ונבדק");
    });

    // MEH-1843 inverts this case. It previously asserted cosmetics got the
    // IDENTICAL body as license — which is exactly the flaw the ticket fixes:
    // a cosmetics business was told it "operates under licence". The two must
    // now differ.
    it("hero popover copy for cosmetics differs from the license variant", () => {
      render(
        <BadgeRow
          producer={{ ...VERIFIED_LICENSE, verification_doc_type: "cosmetics" }}
        />,
      );
      // MEH-2216: cosmetics now HAS a card tooltip, so its seal takes the
      // aria_verified branch and no longer matches the bare plain name. The
      // subject of this test is unchanged (hero body copy); only the locator
      // moved, and it is pinned to the composed form so a silent regression
      // back to the plain label reds it.
      fireEvent.click(screen.getByRole("button", { name: /^בית עסק מאומת\. / }));
      const pop = screen.getByTestId("badge-tooltip-verified");
      expect(pop.textContent).toContain("verified_popover_body_cosmetics");
      expect(pop.textContent).not.toContain("verified_popover_body_license");
      expect(pop.textContent).not.toContain("הוגש ונבדק");
    });

    // CLARIFY a/b: the seal — and therefore this popover — never renders for a
    // non-verified producer, so its manual-approval claim is safe. (MEH-1843
    // retired the flat "ופועל ברישיון" wording this comment used to quote; the
    // gate it describes is unchanged.)
    it("renders NO verified seal (and no popover) when verification_tier !== verified", () => {
      const { container } = render(
        <BadgeRow producer={{ verification_tier: "declared" }} />,
      );
      expect(container.querySelector('[data-badge="verified"]')).toBeNull();
    });

    it("card surface renders the icon-only seal (no word)", () => {
      render(<BadgeRow producer={VERIFIED_LICENSE} surface="card" />);
      const btn = screen.getByRole("button", { name: /מאומת/ });
      expect(btn).toHaveAttribute("data-badge", "verified");
      expect(btn.textContent).toBe(""); // seal glyph only — the name stays the hero
    });

    // MEH-2032: text-accent (#896714) on bg-accent/10 composited over the cream
    // page background computes 4.07:1 — below the 4.5:1 AA floor for this
    // text-xs (12px) chip. bg-surface-card (solid #fffefb) gets it to 5.19:1,
    // the same usage-level fix already applied to the iconOnly seal above
    // (MEH-2025/#2825). Asserts the FIXED class is present and the FAILING one
    // is gone — a presence-only check on bg-surface-card alone couldn't
    // distinguish "fixed" from "never had the bug", so both sides are pinned.
    it("hero-surface textual chip uses the AA-passing bg-surface-card, not bg-accent/10", () => {
      render(<BadgeRow producer={VERIFIED_LICENSE} />);
      const btn = screen.getByRole("button", { name: /מאומת/ });
      const pill = btn.querySelector("span");
      expect(pill.className).toContain("bg-surface-card");
      expect(pill.className).not.toContain("bg-accent/10");
    });

    // MEH-1170: the S12 "מוצהר" chip contradicted ADR-022 ("tier 2 = no
    // badge") and was removed. Declared renders no tier badge on ANY surface;
    // the affirmative explanation lives on /about/process (MEH-2710).
    it("declared renders no tier badge on the hero surface (ADR-022 no-badge)", () => {
      const { container } = render(
        <BadgeRow producer={{ verification_tier: "declared" }} />,
      );
      expect(container.innerHTML).toBe("");
      expect(screen.queryByText("מוצהר")).not.toBeInTheDocument();
    });

    it("declared renders NOTHING on the card surface (no negative tag)", () => {
      const { container } = render(
        <BadgeRow producer={{ verification_tier: "declared" }} surface="card" />,
      );
      expect(container.innerHTML).toBe("");
    });

    it("null tier renders no tier badge at all", () => {
      render(
        <BadgeRow producer={{ verification_tier: null, is_recommended: true }} />,
      );
      expect(screen.queryByText("מאומת")).not.toBeInTheDocument();
      expect(screen.queryByText("מוצהר")).not.toBeInTheDocument();
      expect(screen.getByText("בחירת העורכות")).toBeInTheDocument(); // MEH-1492 rename
    });

    // MEH-1492: the recommended badge popover links to the /about criteria +
    // ADR-030 promise (mirrors the verified seal → /about#verification).
    it("recommended badge popover links to /about/badges#editors-pick (MEH-3667)", async () => {
      const { container } = render(
        <BadgeRow producer={{ verification_tier: null, is_recommended: true }} />,
      );
      // open the popover by clicking the chip trigger
      fireEvent.click(screen.getByText("בחירת העורכות"));
      const link = container.querySelector('a[href="/about/badges#editors-pick"]');
      expect(link).not.toBeNull();
    });

    // MEH-2701: every other hero badge links to its evidence group on the
    // /about/badges explainer; the card surface stays plain text.
    it("self-declared hero badge popover links to /about/badges#self-declared", () => {
      const { container } = render(<BadgeRow producer={{ grass_fed: true }} />);
      fireEvent.click(screen.getByText("גראס פד"));
      expect(container.querySelector('a[href="/about/badges#self-declared"]')).not.toBeNull();
    });

    it("card surface badge popover has no explainer link", () => {
      const { container } = render(<BadgeRow producer={{ grass_fed: true }} surface="card" />);
      fireEvent.click(screen.getByText("גראס פד"));
      expect(container.querySelector('a[href^="/about/badges"]')).toBeNull();
    });
  });
});

// MEH-2849: at 200% text on a 375 phone the «עסק של מילואימניקים» pill was
// wider than its card and ran 35px off-screen (44-text-scale, / and
// /producers). The label may now shrink and break, so a long label wraps INSIDE
// the card, and the pill is rounded-xl so a wrapped pill stays a rounded
// rectangle. jsdom has no layout, so this pins the classes that make it
// possible; the 200% run is in e2e/flows/44-text-scale.spec.ts.
describe("BadgeRow — a long card label stays inside the card on one line (MEH-2849 · MEH-4339)", () => {
  it("listitem, button and pill are max-w-full; the label can shrink and is cut, not broken", () => {
    render(<BadgeRow producer={{ reservist_owned: true, verification_tier: null }} surface="card" limit={2} />);
    const button = document.querySelector('button[data-badge="reservist_owned"]');
    expect(button, "control: the reservist badge renders on the card").not.toBeNull();
    const pill = button.firstElementChild;
    const label = [...pill.children].at(-1);
    expect(button.closest('[role="listitem"]').className.split(/\s+/)).toContain("max-w-full");
    expect(button.className.split(/\s+/)).toContain("max-w-full");
    expect(pill.className.split(/\s+/)).toContain("max-w-full");
    // MEH-4339: on a card the label is one line, cut with an ellipsis — it
    // never breaks inside itself (it stacked letter by letter at 200%).
    expect(label.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-w-0", "truncate"]));
    expect(label.className).not.toContain("overflow-wrap");
    expect(label.textContent.length).toBeGreaterThan(0);
    expect(pill.className.split(/\s+/)).toContain("rounded-xl");
    expect(pill.className.split(/\s+/)).not.toContain("rounded-full");
  });
});


// MEH-4339: «עסק של מילואימניקים» is too long for a phone card; the card shows
// its short label, the business page and the tap note keep the full words.
describe("BadgeRow — the reservist badge's card label (MEH-4339)", () => {
  it("card: the short label, with the full words in the button's name", () => {
    render(<BadgeRow producer={{ reservist_owned: true }} surface="card" limit={2} />);
    const button = document.querySelector('button[data-badge="reservist_owned"]');
    expect(button.textContent).toBe("מילואימניקים");
    expect(button.getAttribute("aria-label")).toContain("עסק של מילואימניקים");
  });
  // WCAG 2.5.3 (MEH-4467): «Cert. kosher» was read as «Verified kosher», so
  // saying what the pill shows did not press it. English only, nearly.
  it.each([
    [{ label: "Verified kosher", cardLabel: "Cert. kosher" }, "Cert. kosher, Verified kosher"],
    [{ label: "עסק של מילואימניקים", cardLabel: "מילואימניקים" }, "עסק של מילואימניקים"],
    [{ label: "חדש" }, "חדש"],
  ])("what is read holds the words on the pill: %o", (badge, spoken) => {
    expect(spokenLabel(badge)).toBe(spoken);
  });
  it("business page: the full label from md, the short one on a phone (Sapir 28/12)", () => {
    render(<BadgeRow producer={{ reservist_owned: true }} />);
    expect(screen.getByText("עסק של מילואימניקים").className).toBe("hidden md:inline");
    expect(screen.getByText("מילואימניקים").className).toBe("md:hidden");
  });
});

// MEH-4339: a one-certificate kosher pill names the certificate; on a card it
// uses that certificate's short name when it has one, on the page the full one.
describe("resolveCardLabel — kashrut short names (MEH-4339)", () => {
  // Synthetic copy: a short name on chalak is a fixture, not the real message.
  const msgs = { "badges.chalak.label": "בשר חלק (גלאט)", "badges.chalak.short_label": "גלאט", "badges.mehadrin.label": "מהדרין" };
  const tKashrut = Object.assign((k) => msgs[k] ?? k, { has: (k) => k in msgs });
  const kosher = { key: "kosher", label: "כשרות מאומתת" };

  it("card: the certificate's short name", () => {
    expect(resolveCardLabel(kosher, { kashrut_badges: ["chalak"] }, tKashrut)).toBe("גלאט");
  });
  it("page: the certificate's full name", () => {
    expect(resolveBadgeLabel(kosher, { kashrut_badges: ["chalak"] }, tKashrut)).toBe("בשר חלק (גלאט)");
  });
  it("card, no short name: the full certificate name", () => {
    expect(resolveCardLabel(kosher, { kashrut_badges: ["mehadrin"] }, tKashrut)).toBe("מהדרין");
  });
  it("card, two certificates: the general label (short form if any)", () => {
    expect(resolveCardLabel({ ...kosher, cardLabel: "כשר" }, { kashrut_badges: ["mehadrin", "chalak"] }, tKashrut)).toBe("כשר");
  });
});
