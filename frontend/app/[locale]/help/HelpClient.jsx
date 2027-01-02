// @ts-check
"use client";

/**
 * Module:   HelpClient
 * Purpose:  The body of /help: the search field, the way to an order that
 *           went wrong and the two lists of closed questions.
 * States:   no search → the way to an order, the first topic of each part, the
 *           other topics and the guides as closed rows; a search → only what
 *           matches: 0 (EmptyState with the way to write to us), 1 question
 *           (it opens), many (closed, each topic they are in open).
 * Does NOT: ask the server; the whole list is on the page already.
 * Related:  lib/offer-search.js offersMatching (Hebrew word forms, the same
 *           rules as the site's other searches) · components/FaqRow.jsx.
 * History:  Refs MEH-4467 (creation) · MEH-1266 (the way to an order).
 */
import { useState } from "react";
import { useTranslations } from "next-intl";
import { MagnifyingGlass } from "@phosphor-icons/react";
import { Link as RouterLink } from "@/i18n/navigation";
import FaqRow from "@/components/FaqRow";
import MyOrdersButton from "@/components/MyOrdersButton";
import DisclosureRow from "@/components/ui/DisclosureRow";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/ui/EmptyState";
import Heading from "@/components/ui/Heading";
import Input from "@/components/ui/Input";
import Link from "@/components/ui/Link";
import PillTabs, { pillPanelId, pillTabId } from "@/components/ui/PillTabs";
import PageTitle from "@/components/ui/PageTitle";
import SectionHeading from "@/components/ui/SectionHeading";
import { uiNames } from "@/components/ui/UiNames";
import { offersMatching } from "@/lib/offer-search";
import { useStoredValue } from "@/lib/use-client-store";
import ContactUsLink, { useContactUs } from "@/components/ContactUsLink";

/**
 * @typedef {{ id: string, question: string, answer: string, words: string, link: { href: string, label: string } | null }} Topic
 * @typedef {{ key: string, title: string, topics: Topic[] }} Group
 * @typedef {{ id: string, href: string, title: string, preview: string }} Guide
 */

/** @param {Group[]} groups @param {string} query */
const matching = (groups, query) => groups
  .map((g) => ({ ...g, topics: offersMatching(g.topics, query, (r) => [r.question, r.answer, r.words, g.title]) }))
  .filter((g) => g.topics.length > 0);

/** @param {Group[]} groups */
const size = (groups) => groups.reduce((n, g) => n + g.topics.length, 0);

/** The part the address asks for. */
const readLinkedPart = () => (window.location.hash === "#business" ? "business" : "customers");

/** @param {{ customers: Group[], business: Group[], guides: Guide[], guidesTitle: string }} props */
export default function HelpClient({ customers, business, guides, guidesTitle }) {
  const t = useTranslations("help");
  const tOrder = useTranslations("order_help");
  const tNav = useTranslations("nav.footer");
  const contact = useContactUs();
  const [query, setQuery] = useState("");
  // /help#business opens the business part, until a tab is picked.
  const linked = useStoredValue(readLinkedPart, "customers");
  const [picked, setPicked] = useState(/** @type {string | null} */ (null));
  const part = picked ?? linked;
  const searching = query.trim().length > 0;
  const shownCustomers = matching(customers, query);
  const shownBusiness = matching(business, query);
  const shownGuides = offersMatching(guides, query, (g) => [g.title, g.preview, guidesTitle]);
  const questions = size(shownCustomers) + size(shownBusiness);
  const order = [{ title: tOrder("title"), body: `${t("order_problem.lead")} ${t.markup("order_problem.then_us", { link: (chunks) => chunks })}`, words: t("order_problem.words") }];
  const showOrder = offersMatching(order, query, (o) => [o.title, o.body, o.words]).length > 0;
  const count = questions + shownGuides.length + (showOrder ? 1 : 0);
  const openOnly = searching && questions === 1;
  const businessTitle = tNav("group_business_heading");

  return (
    <section className="bg-background text-text">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-10 sm:pt-16 pb-12">
        <PageTitle kind="page" className="mb-5">{t("title")}</PageTitle>
        <Input
          type="search"
          pill
          label={t("search_label")}
          placeholder={t("search_placeholder")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape") setQuery(""); }}
          startAdornment={<MagnifyingGlass size={20} aria-hidden="true" />}
          autoComplete="off"
          enterKeyHint="search"
        />
        <p role="status" className="sr-only">{searching ? t("count", { count }) : ""}</p>

        {showOrder && (
          // Screen review 1/1/2027: the most asked-for help goes first, as in the
          // big help centres, but as two buttons and one line, not a paragraph.
          <Card as="section" aria-labelledby="help-order-problem" className="mt-5">
            <Heading level={2} size={4} id="help-order-problem">{order[0].title}</Heading>
            {/* Sapir 2/1/2027: the business first, so «כתבו לנו» is a link under
                it and not a button beside «ההזמנות שלי». */}
            <p className="mt-1 text-text">{t("order_problem.lead")}</p>
            <MyOrdersButton className="mt-3" />
            <div className="mt-3 space-y-1 text-sm text-fg-muted">
              <p>{uiNames(t("order_problem.guest_short"))}</p>
              <p>{t.rich("order_problem.then_us", { link: (chunks) => <ContactUsLink topic="order" className="tap-area font-semibold">{chunks}</ContactUsLink> })}</p>
            </div>
          </Card>
        )}

        {!searching && (
          // One part at a time: the tab is the part's title, so the name is
          // not written again under it.
          <PillTabs
            idPrefix="help"
            label={t("parts_aria")}
            tabs={[{ value: "customers", label: t("customers") }, { value: "business", label: businessTitle }]}
            value={part}
            onChange={setPicked}
            equal
            className="mt-6"
          />
        )}

        <noscript><style>{"[data-help-part]{display:block!important}"}</style></noscript>

        {count === 0 ? (
          <EmptyState
            headingLevel={2}
            title={t("empty_title")}
            description={t("empty_body")}
            ctaLabel={contact.label}
            ctaHref={contact.href}
          />
        ) : (
          <>
            {shownCustomers.length > 0 && (
              <Part id="customers" title={t("customers")} groups={shownCustomers} open={openOnly} searching={searching} shown={part === "customers"} />
            )}
            {shownBusiness.length + shownGuides.length > 0 && (
              <Part id="business" title={businessTitle} groups={shownBusiness} open={openOnly} searching={searching} shown={part === "business"}>
                {shownGuides.length > 0 && (searching ? (
                  <div data-testid="help-guides">
                    <Heading level={3} className="mb-1">{guidesTitle}</Heading>
                    <GuideLinks guides={shownGuides} withPreview />
                  </div>
                ) : (
                  <DisclosureRow label={<TopicTitle>{guidesTitle}</TopicTitle>} testId="help-guides">
                    <div className="pb-4"><GuideLinks guides={shownGuides} /></div>
                  </DisclosureRow>
                ))}
              </Part>
            )}
            <p className="mt-10 rounded-lg bg-background-alt p-5 text-base">
              {t.rich("ask", { link: (chunks) => <ContactUsLink variant="inherit" className="text-primary-dark">{chunks}</ContactUsLink> })}
            </p>
          </>
        )}
      </div>
    </section>
  );
}

/** A heading inside the row, so a screen reader can jump between topics.
 * @param {{ children: import("react").ReactNode }} props */
function TopicTitle({ children }) {
  return <Heading level={3} size={4} variant="sans">{children}</Heading>;
}

/** A search also matches a guide's first line, so its results show that line.
 * @param {{ guides: Guide[], withPreview?: boolean }} props */
function GuideLinks({ guides, withPreview = false }) {
  return (
    <ul className="grid sm:grid-cols-2 sm:gap-x-10">
      {guides.map((g) => (
        <li key={g.id}>
          <RouterLink href={g.href} className="flex min-h-touch items-center py-2 font-semibold text-primary hover:underline focus-ring rounded-sm">
            {g.title}
          </RouterLink>
          {withPreview && <p className="pb-2 text-sm text-fg-muted">{g.preview}</p>}
        </li>
      ))}
    </ul>
  );
}

/** @param {{ topics: Topic[], open: boolean }} props */
function Questions({ topics, open }) {
  return (
    <div className="space-y-2">
      {topics.map((r) => (
        // The key carries `open`, so a row a search opened is closed
        // again when the search changes.
        <FaqRow key={`${r.id}-${open}`} question={r.question} open={open} extra={r.link ? <Link href={r.link.href} className="inline-flex min-h-touch items-center">{r.link.label}</Link> : null}>
          {r.answer}
        </FaqRow>
      ))}
    </div>
  );
}

/**
 * Every topic of a part is the same row; the first one is open and the others
 * closed, so the page opens as a short list. A search opens every match.
 * @param {{ id: string, title: string, groups: Group[], open: boolean, searching: boolean, shown: boolean, children?: import("react").ReactNode }} props
 */
function Part({ id, title, groups, open, searching, shown, children = null }) {
  // A search looks in both parts, so both show, each under its name. Otherwise
  // the closed part stays in the HTML (the page's text for readers without JS).
  const panel = searching
    ? { "aria-labelledby": `${id}-title` }
    : { role: "tabpanel", id: pillPanelId("help", id), "aria-labelledby": pillTabId("help", id) };
  return (
    <section {...panel} data-help-part="" className={`${searching ? "mt-10" : "mt-4"} ${searching || shown ? "" : "hidden"}`}>
      <SectionHeading size="content" id={`${id}-title`} className={searching ? "mb-5" : "sr-only"}>{title}</SectionHeading>
      <div className="border-b border-border" data-testid={`help-topics-${id}`}>
        {groups.map((g, i) => (
          // The key carries `searching`: a search opens every topic it found,
          // and clearing it brings the short list back.
          <DisclosureRow key={`${g.key}-${searching}`} label={<TopicTitle>{g.title}</TopicTitle>} defaultOpen={searching || i === 0} testId={`help-topic-${g.key}`}>
            <div className="pb-5"><Questions topics={g.topics} open={open} /></div>
          </DisclosureRow>
        ))}
        {children}
      </div>
    </section>
  );
}
