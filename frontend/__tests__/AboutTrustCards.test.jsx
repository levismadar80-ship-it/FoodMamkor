import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";
import en from "../messages/en.json";
import { clientMessagesFor } from "@/lib/client-messages";

/**
 * MEH-2827 PR 1 — /about trust cards, founder story, closing band and the
 * comparison table, as approved on the FinalAbout board (Sapir 08/11).
 * Rendered with the REAL Hebrew catalog through the root client message set,
 * so a key in the wrong namespace fails here.
 */

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/about",
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: {} })),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    put: vi.fn(() => Promise.resolve({ data: {} })),
  },
}));
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
  default: ({ fill, priority, unoptimized, ...props }) => <img {...props} />,
}));

beforeAll(() => {
  global.IntersectionObserver = class {
    observe() {}
    disconnect() {}
    unobserve() {}
  };
});

import AboutClient from "@/app/[locale]/about/AboutClient";
import TrustBadge from "@/components/TrustBadge";
import BadgesExplainer from "@/app/[locale]/about/badges/BadgesExplainer";
import { shown } from "./helpers/shown-text";

const C = he.about.consumer;
const classes = (el) => (el?.getAttribute("class") || "").split(/\s+/);

// The three bodies as they read BEFORE the split (verbatim from staging,
// 08/11). The split may only move line breaks, never words.
const OLD_HE = {
  verification:
    // MEH-4779: first paragraph changed on purpose; a page we built that nobody claimed signed no declaration.
    "תג \"מאומת\" מופיע רק אצל מי שבדקנו לו מסמך רישוי או אישור פטור. לחיצה על התג מראה מתי בדקנו. בית עסק בלי התג אושר אצלנו כמו כולם, אבל לא בדקנו מסמכים שלו.",
  editors_pick:
    // MEH-3323 (Sapir 15/11): words changed on purpose — founder voice is plural now. 16/12: last clause completed («להכיר אותו… להגיע אליו», cold read).
    "מדי פעם אנחנו מסמנות עסק שאהבנו במיוחד, בגלל איכות המוצרים, הטריות, או סיפור שראוי שתכירו. זו בחירה אישית שלנו, אחרי היכרות עם העסק. שני דברים חשוב שתדעו: אי אפשר לשלם על התגית הזו, לא בפרימיום ולא בשום דרך אחרת. והיא לא ציון. עסק בלי התגית הוא לא פחות טוב; פשוט עוד לא הספקנו להכיר אותו, או שעוד לא יצא לנו להגיע אליו.",
  community_leader:
    "את התג הזה אנחנו לא מעניקות, הלקוחות מעניקים אותו. הוא מופיע מעצמו אצל בית עסק שקיבל לפחות 10 ביקורות, בדירוג ממוצע של 4.5 ומעלה. אי אפשר לבקש אותו ואי אפשר לשלם עליו, והוא יורד מעצמו אם הממוצע יורד. ועסק בלי התג הוא לא פחות טוב: לפעמים הוא פשוט חדש כאן, ועוד לא הספיקו לכתוב עליו.",
};
const OLD_EN = {
  verification:
    "The \"Verified\" badge appears only on a business whose licensing document or exemption we checked. Tap the badge to see when we checked. A business without the badge was approved like everyone else, but we have not checked its documents.",
  editors_pick:
    // MEH-3323: plural founder voice.
    "Every so often we mark a business we especially loved, for the quality of its products, its freshness, or a story worth knowing. It's our personal choice, after getting to know the business. Two things worth knowing: you can't pay for this tag, not with premium, not in any other way. And it isn't a score. A business without it is no less good; we simply haven't gotten to it yet, or the moment hasn't come.",
  community_leader:
    "We don't award this badge, customers do. It appears on its own for a business with at least 10 reviews and an average rating of 4.5 or higher. You can't ask for it and you can't pay for it, and it goes away on its own if the average drops. And a business without it is no less good: sometimes it's simply new here, and you haven't had the chance to write about it yet.",
};
const PARTS = {
  verification: ["body_1", "body_2"],
  editors_pick: ["body_1", "list_lead", "item_1", "item_2"],
  community_leader: ["body_1", "body_2"],
};

function renderAbout() {
  return render(
    <NextIntlClientProvider locale="he" messages={clientMessagesFor("about", he)}>
      <AboutClient />
    </NextIntlClientProvider>,
  );
}

describe("split copy keeps every word (he + en)", () => {
  for (const [lang, msgs, old] of [
    ["he", he, OLD_HE],
    ["en", en, OLD_EN],
  ]) {
    for (const section of Object.keys(PARTS)) {
      it(`${lang} ${section}: joined parts == the old body`, () => {
        const c = msgs.about.consumer[section];
        expect(PARTS[section].map((k) => c[k]).join(" ")).toBe(old[section]);
        expect(c.body).toBeUndefined();
      });
    }
  }
});

// MEH-3667 (Sapir 21/11): the full cards moved to /about/badges. /about keeps
// the three badge faces, the licence rule, «badges can't be bought» and the
// link, inside «כך אנחנו בוחרות» (Sapir 23/12/2026).
describe("/about trust group — a summary that links to /about/badges", () => {
  it("the three faces, the licence rule, not for sale and the link; no cards", () => {
    renderAbout();
    const group = screen.getByTestId("about-trust");
    expect(within(group.closest("section")).getByRole("heading", { level: 2 }).textContent).toBe(C.values.heading);
    expect(group.textContent).toContain(shown(C.values.licence));
    expect(group.textContent).toContain(C.values.not_for_sale);
    expect(group.querySelectorAll("article")).toHaveLength(0);
    expect(group.querySelectorAll("h3")).toHaveLength(0);
    for (const body of [C.verification.body_1, C.editors_pick.body_1, C.community_leader.body_1]) {
      expect(group.textContent).not.toContain(body);
    }
    const faces = within(group).getByTestId("about-badge-faces");
    expect(faces.querySelector('[data-testid="verified-chip"]').textContent).toBe(he.producer.badge.verified_label);
    expect(classes(faces.querySelector('[data-testid="editors-pick-chip"]'))).toEqual(
      expect.arrayContaining(["bg-accent", "text-white", "rounded-full"]),
    );
    expect(faces.querySelector('[data-testid="community-chip"]').textContent).toBe(he.trust.tier_4.label);
    const link = screen.getByRole("link", { name: C.badges_link.label });
    expect(link.getAttribute("href")).toBe("/about/badges");
  });

  it("old anchors still land on this section", () => {
    renderAbout();
    const group = screen.getByTestId("about-trust");
    for (const id of ["verification", "editors-pick", "community-leader"]) {
      expect(group.contains(document.getElementById(id))).toBe(true);
    }
  });

  it("no popover trigger in the faces (the verified seal is not BadgeRow's button)", () => {
    renderAbout();
    const group = screen.getByTestId("about-trust");
    expect(group.querySelector('[data-badge="verified"]')).toBeNull();
    expect(group.querySelector("[aria-haspopup]")).toBeNull();
  });
});

describe("/about/badges carries the full text /about used to show (MEH-3667)", () => {
  function renderBadges() {
    return render(
      <NextIntlClientProvider locale="he" messages={clientMessagesFor("about/badges", he)}>
        <BadgesExplainer />
      </NextIntlClientProvider>,
    );
  }

  it("verified: both paragraphs, under #verification", () => {
    renderBadges();
    const v = document.getElementById("verification");
    expect(v.getAttribute("data-testid")).toBe("badges-item-verified");
    const ps = [...v.querySelectorAll("p")].map((p) => p.textContent);
    expect(ps).toEqual([C.verification.body_1, C.verification.body_2].map(shown));
  });

  it("editor's pick: paragraph, lead line, then the 2-item list with gold dots, under #editors-pick", () => {
    renderBadges();
    const e = document.getElementById("editors-pick");
    expect(e.getAttribute("data-testid")).toBe("badges-item-recommended");
    const ps = [...e.querySelectorAll(":scope > p")].map((p) => p.textContent);
    expect(ps).toEqual([C.editors_pick.body_1, C.editors_pick.list_lead]);
    const items = e.querySelectorAll("ul > li");
    expect([...items].map((li) => li.textContent)).toEqual([C.editors_pick.item_1, C.editors_pick.item_2]);
    for (const li of items) {
      expect(classes(li.querySelector('[aria-hidden="true"]'))).toEqual(expect.arrayContaining(["bg-current", "text-accent", "rounded-full"]));
    }
  });

  it("community leader: both paragraphs, under #community-leader", () => {
    renderBadges();
    const c = document.getElementById("community-leader");
    expect(c.getAttribute("data-testid")).toBe("badges-item-community_leader");
    const ps = [...c.querySelectorAll(":scope > p")].map((p) => p.textContent);
    expect(ps).toEqual([C.community_leader.body_1, C.community_leader.body_2]);
  });
});

describe("founder story — three paragraphs, the rest in a closed row", () => {
  it("p1, p3, p5 and the signature show; p2, p4, p6 and caption3 wait inside the row", () => {
    renderAbout();
    const row = screen.getByTestId("about-story-full");
    expect(row.tagName).toBe("DETAILS");
    expect(row.hasAttribute("open")).toBe(false);
    expect(within(row).getByText(C.story.full).closest("summary")).not.toBeNull();
    for (const key of ["p2", "p4", "p6", "caption3"]) expect(row.textContent).toContain(C.story[key]);
    for (const key of ["p1", "p3", "p5"]) {
      expect(row.textContent).not.toContain(C.story[key]);
      expect(screen.getByText(C.story[key])).toBeTruthy();
    }
    expect(screen.getByTestId("about-signature").textContent).toBe(`${he.about.signature.name} · ${he.about.signature.role}`);
  });
});

describe("the page ends with a card of ways on, then one band for a business", () => {
  it("the card: contact, recommend, why local; the band: join and the joining questions", () => {
    renderAbout();
    const band = screen.getByTestId("about-close");
    expect([...band.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual([
      "/join",
      "/about/for-businesses",
    ]);
    expect(["about-contact-link", "about-close-recommend-link", "about-close-why-local-link"].map((id) => screen.getByTestId(id).getAttribute("href"))).toEqual([
      "/contact",
      "/recommend",
      "/about/why-local",
    ]);
    expect(screen.getByTestId("about-biz-strip").textContent).toBe(he.about.biz_strip);
  });
});

describe("comparison table — the Mehamakor column stands out", () => {
  it("58/42 columns, gold header rule, seed mark, ✓ per brand cell and − per supermarket cell", () => {
    renderAbout();
    const table = screen.getByTestId("about-comparison").querySelector("table");
    const cols = [...table.querySelectorAll("colgroup col")].map((c) => c.style.width);
    expect(cols).toEqual(["58%", "42%"]);
    const heads = table.querySelectorAll("thead th");
    for (const th of heads) expect(classes(th)).toContain("border-b-accent/35");
    // One card stands behind the whole column (MEH-4821), so its cells draw no ground.
    expect(table.previousElementSibling.className).toMatch(/\bbg-surface\b.*\bw-\[58%\]/);
    const seed = heads[0].querySelector("img");
    expect(seed.getAttribute("src")).toContain("logo.svg");
    expect(seed.getAttribute("aria-hidden")).toBe("true");
    const rows = table.querySelectorAll("tbody tr");
    expect(rows.length).toBeGreaterThan(0);
    for (const tr of rows) {
      const brand = tr.querySelector("th[scope=row]");
      expect(brand.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
      expect(tr.querySelector('td svg[aria-hidden="true"]')).not.toBeNull();
    }
  });
});

describe("closing heading in plural (row 2)", () => {
  it("about.consumer.cta.heading", () => {
    expect(he.about.consumer.cta.heading).toBe("בניתם עסק שמגיע לו בית? אנחנו רוצות להכיר");
  });
});

describe("the community chip IS the TrustBadge tier-4 face", () => {
  it("same classes and label as the real TrustBadge (no tooltip wrapper, no aria-label)", () => {
    const { container } = render(
      <NextIntlClientProvider locale="he" messages={clientMessagesFor("about", he)}>
        <TrustBadge tier={4} />
      </NextIntlClientProvider>,
    );
    const real = container.querySelector(".bg-warning-50");
    const realClasses = classes(real).filter(Boolean).sort();
    document.body.innerHTML = "";
    renderAbout();
    const chip = screen.getByTestId("community-chip");
    expect(classes(chip).filter(Boolean).sort()).toEqual(realClasses);
    expect(chip.textContent).toBe(real.textContent.trim());
    expect(chip.hasAttribute("aria-label")).toBe(false);
  });
});


// MEH-4406: /about passes the shopper FAQ (server HubFaq) in the `faq` slot.
// The client page draws it only when given, so the slot itself is what fails
// if the page stops rendering it.
describe("/about shows the shopper FAQ it is given", () => {
  it("renders the faq slot, and nothing in its place without one", () => {
    const { unmount } = render(
      <NextIntlClientProvider locale="he" messages={clientMessagesFor("about", he)}>
        <AboutClient faq={<section id="faq" data-testid="hub-faq">שאלות</section>} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("hub-faq").id).toBe("faq");
    unmount();
    renderAbout();
    expect(screen.queryByTestId("hub-faq")).toBeNull();
  });
});
