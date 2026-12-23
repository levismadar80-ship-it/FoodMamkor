// @ts-check
"use client";

/**
 * Module:   HelpClient
 * Purpose:  The body of /help: the search field and the two lists of closed
 *           questions.
 * States:   no search → everything, closed; a search → only the rows that
 *           match: 0 (EmptyState with the way to write to us), 1 question
 *           (it opens), many (closed, under their headings).
 * Does NOT: ask the server; the whole list is on the page already.
 * Related:  lib/offer-search.js offersMatching (Hebrew word forms, the same
 *           rules as the site's other searches) · components/FaqRow.jsx.
 * History:  Refs MEH-4467 (creation).
 */
import { useState } from "react";
import { useTranslations } from "next-intl";
import { MagnifyingGlass } from "@phosphor-icons/react";
import { Link as RouterLink } from "@/i18n/navigation";
import FaqRow from "@/components/FaqRow";
import EmptyState from "@/components/ui/EmptyState";
import Heading from "@/components/ui/Heading";
import Input from "@/components/ui/Input";
import Link from "@/components/ui/Link";
import PageTitle from "@/components/ui/PageTitle";
import SectionHeading from "@/components/ui/SectionHeading";
import { offersMatching } from "@/lib/offer-search";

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

/** @param {{ customers: Group[], business: Group[], guides: Guide[], guidesTitle: string }} props */
export default function HelpClient({ customers, business, guides, guidesTitle }) {
  const t = useTranslations("help");
  const tNav = useTranslations("nav.footer");
  const [query, setQuery] = useState("");
  const searching = query.trim().length > 0;
  const shownCustomers = matching(customers, query);
  const shownBusiness = matching(business, query);
  const shownGuides = offersMatching(guides, query, (g) => [g.title, g.preview, guidesTitle]);
  const questions = size(shownCustomers) + size(shownBusiness);
  const count = questions + shownGuides.length;
  const openOnly = searching && questions === 1;
  const businessTitle = tNav("group_business_heading");

  return (
    <section className="bg-background text-text">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-10 sm:pt-16 pb-12">
        <PageTitle kind="page" tone="primary" className="mb-5">{t("title")}</PageTitle>
        <Input
          type="search"
          label={t("search_label")}
          placeholder={t("search_placeholder")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape") setQuery(""); }}
          startAdornment={<MagnifyingGlass size={18} aria-hidden="true" />}
          autoComplete="off"
          enterKeyHint="search"
        />
        <p role="status" className="sr-only">{searching ? t("count", { count }) : ""}</p>

        {!searching && (
          <nav aria-label={t("parts_aria")} className="mt-3 flex gap-6">
            <a href="#customers" className={JUMP}>{t("customers")}</a>
            <a href="#business" className={JUMP}>{businessTitle}</a>
          </nav>
        )}

        {count === 0 ? (
          <EmptyState
            headingLevel={2}
            title={t("empty_title")}
            description={t("empty_body")}
            ctaLabel={tNav("contact")}
            ctaHref="/contact"
          />
        ) : (
          <>
            {shownCustomers.length > 0 && (
              <Part id="customers" title={t("customers")} groups={shownCustomers} open={openOnly} />
            )}
            {shownBusiness.length + shownGuides.length > 0 && (
              <Part id="business" title={businessTitle} groups={shownBusiness} open={openOnly}>
                {shownGuides.length > 0 && (
                  <div className="mt-8" data-testid="help-guides">
                    <Heading level={3} className="mb-3">{guidesTitle}</Heading>
                    <ul className="rounded-lg border border-border bg-surface divide-y divide-border">
                      {shownGuides.map((g) => (
                        <li key={g.id}>
                          <RouterLink href={g.href} className="block min-h-touch px-4 py-3 rounded-lg hover:bg-green-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                            <span className="block font-semibold text-primary">{g.title}</span>
                            <span className="block text-sm text-fg-muted">{g.preview}</span>
                          </RouterLink>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </Part>
            )}
            <p className="mt-10 rounded-lg bg-background-alt p-5 text-base">
              {t.rich("ask", { link: (chunks) => <Link href="/contact">{chunks}</Link> })}
            </p>
          </>
        )}
      </div>
    </section>
  );
}

const JUMP = "inline-flex min-h-touch items-center text-primary font-semibold underline decoration-primary/35 underline-offset-[5px] hover:decoration-current rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";

/** @param {{ id: string, title: string, groups: Group[], open: boolean, children?: import("react").ReactNode }} props */
function Part({ id, title, groups, open, children = null }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="mt-10 scroll-mt-24">
      <SectionHeading size="content" id={`${id}-title`} className="mb-5">{title}</SectionHeading>
      <div className="space-y-8">
        {groups.map((g) => (
          <div key={g.key}>
            <Heading level={3} className="mb-3">{g.title}</Heading>
            <div className="space-y-2">
              {g.topics.map((r) => (
                // The key carries `open`, so a row a search opened is closed
                // again when the search changes.
                <FaqRow key={`${r.id}-${open}`} question={r.question} open={open} extra={r.link ? <Link href={r.link.href} className="inline-flex min-h-touch items-center">{r.link.label}</Link> : null}>
                  {r.answer}
                </FaqRow>
              ))}
            </div>
          </div>
        ))}
      </div>
      {children}
    </section>
  );
}
