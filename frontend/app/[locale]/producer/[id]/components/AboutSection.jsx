// @ts-check
"use client";
/**
 * Module:   AboutSection
 * Purpose:  «אודות» on the business page: the first three lines of the text
 *           and who is behind the business, the rest behind «קראו עוד».
 * Does NOT: measure the text (the choice is made from its length, so the
 *           server HTML is final), or take the hidden part out of the page:
 *           search engines read all of it.
 * Related:  OwnerCard.jsx (nested), ShopOwnershipLine.jsx (last line, only on
 *           a page no account owns), ProducerSections.jsx (mount)
 * History:  MEH-4467 (creation, Sapir 23/12); MEH-2592 («מאחורי העסק» inside
 *           «אודות»), MEH-1306 (the anchor and the owner's pencil)
 */
import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import FadeInSection, { REVEAL_PRESET } from "@/components/FadeInSection";
import OwnerSectionEditLink from "@/components/OwnerSectionEditLink";
import SectionHeading from "@/components/ui/SectionHeading";
import ShowMore from "@/components/ui/ShowMore";
import { hebrewLang } from "@/lib/hebrew-lang";
import OwnerCard from "./OwnerCard";
import ShopOwnershipLine from "./ShopOwnershipLine";

const CLAMP_LINES = 3;
// `max-w-read` holds a line to 75 characters: a text counted long here is
// really cut on every width, so the button never opens nothing.
const LINE_CHARS = 75;
// An owner's story longer than this waits behind the button, whole.
const BIO_CHARS = 110;
// The same for a phone's line (under 640px). A text that is long only there is
// cut, and has its button, only there.
const PHONE_LINE_CHARS = 55;

/** @param {string} text @param {number} chars */
const linesOf = (text, chars) =>
  text.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / chars)), 0);

/** @param {{ producer: any }} props */
export default function AboutSection({ producer }) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const text = producer.description.trim();
  const longText = linesOf(text, LINE_CHARS) > CLAMP_LINES;
  const longOnPhone = linesOf(text, PHONE_LINE_CHARS) > CLAMP_LINES;
  const longBio = (producer.owner_bio?.trim() ?? "").length > BIO_CHARS;
  const closed = !open;
  const clamp = longText ? "line-clamp-3" : longOnPhone ? "max-sm:line-clamp-3" : "";
  return (
    <FadeInSection as="section" {...REVEAL_PRESET} id="section-bio" className="mt-12 scroll-mt-[calc(var(--chrome-top,82px)_+_var(--section-nav-h,68px))]">
      <div className="flex items-center gap-2 mb-3">
        <SectionHeading size="content">{t("producer.detail.sections.about")}</SectionHeading>
        <OwnerSectionEditLink producerId={producer.id} anchor="bio" sectionKey="bio" />
      </div>
      <div id={bodyId}>
        <p data-testid="about-text" className={`max-w-read text-text/85 leading-relaxed whitespace-pre-line ${closed ? clamp : ""}`} lang={hebrewLang(text)}>
          <bdi>{text}</bdi>
        </p>
        <OwnerCard producer={producer} nested bioHidden={closed && longBio} />
      </div>
      {(longOnPhone || longBio) && (
        <ShowMore
          size="inline"
          className={`mt-2 ${longText || longBio ? "" : "sm:hidden"}`}
          onClick={() => setOpen((v) => !v)}
          expanded={open}
          aria-controls={bodyId}
          data-testid="about-toggle"
          label={open ? t("producer.detail.sections.products.show_less") : t("producer.detail.sections.about_more")}
        />
      )}
      {producer.can_request_ownership === true && <ShopOwnershipLine producerId={producer.id} />}
    </FadeInSection>
  );
}
