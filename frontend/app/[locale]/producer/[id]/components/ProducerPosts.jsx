// @ts-check
"use client";

/**
 * Module:   ProducerPosts
 * Purpose:  «עדכונים מבית העסק» on a business page: one row with the newest
 *           update's day and first line; a tap opens it and the older live
 *           ones under it, each with its photo.
 * Touches:  nothing — renders `producer.posts` from GET /producers/{id}
 *           (ProducerDetailOut.posts, live only, newest first, at most 10).
 * Does NOT: fetch, filter by date (the server sends live ones only), or show
 *           anything when there are none. Does NOT own the offer: that stays
 *           a structured chip (OfferBadge) on cards and the map.
 * Related:  app/[locale]/producer/dashboard/offer/PostsCard.jsx (where the
 *           owner writes them) · backend/app/services/producer_posts.py
 *           (public_posts; the follower alert links to #section-posts).
 * History:  MEH-4569 (creation, chunk 3). Sapir 10/12: the latest update
 *           above the products, older ones collapsed, nothing if none — the
 *           Google Business Profile «Updates» pattern. MEH-4821 (Sapir
 *           31/12): a row that opens and closes.
 */

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import ImageWithFallback from "@/components/ImageWithFallback";
import Pressable from "@/components/ui/Pressable";
import Box from "@/components/ui/Box";
import { CaretDown, Megaphone } from "@phosphor-icons/react";
import { formatDate } from "@/lib/format-date";
import { parseNaiveUtc } from "@/lib/dates";
import { hebrewLang } from "@/lib/hebrew-lang";

/** @typedef {{ id: string, body: string, image_url?: string | null, created_at: string }} Post */

/** @param {{ post: Post, locale: string, testId: string, dated: boolean }} props */
function PostItem({ post, locale, testId, dated }) {
  const created = parseNaiveUtc(post.created_at);
  return (
    <article className="flex gap-3" data-testid={testId}>
      {post.image_url && (
        <Box className="relative w-20 h-20 sm:w-24 sm:h-24 shrink-0 overflow-hidden">
          <ImageWithFallback src={post.image_url} alt="" fill sizes="96px" className="object-cover" />
        </Box>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-text/85 leading-relaxed whitespace-pre-line break-words" lang={hebrewLang(post.body)}>{post.body}</p>
        {dated && <p className="text-xs text-fg-muted mt-1">
          {/* The API sends naive UTC; dateTime gets the real instant (with Z). */}
          <time dateTime={created?.toISOString()}>{formatDate(created, locale, "dayMonth")}</time>
        </p>}
      </div>
    </article>
  );
}

/** @param {{ posts?: Post[] | null }} props */
export default function ProducerPosts({ posts }) {
  const t = useTranslations("producer.detail.posts");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  // The follower alert links here: she came for the update, so it is open.
  useEffect(() => {
    const openIfTarget = () => {
      if (window.location.hash === "#section-posts") setOpen(true);
    };
    openIfTarget();
    window.addEventListener("hashchange", openIfTarget);
    return () => window.removeEventListener("hashchange", openIfTarget);
  }, []);
  if (!posts || posts.length === 0) return null;
  const [latest, ...older] = posts;
  const rowText = latest.body.split("\n")[0];
  return (
    <section
      id="section-posts"
      className="border-b border-border scroll-mt-[calc(var(--chrome-top,82px)_+_var(--section-nav-h,68px))]"
      data-testid="producer-posts"
      aria-label={t("heading")}
    >
      <div role="heading" aria-level={2}>
      <Pressable
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="producer-posts-body"
        data-testid="producer-posts-row"
        className="flex min-h-[56px] w-full items-center gap-3 py-2 text-start focus-ring-inset"
      >
        <Megaphone size={20} aria-hidden="true" className="shrink-0 text-primary" />
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-fg-muted">{t("heading")}{" · "}{formatDate(parseNaiveUtc(latest.created_at), locale, "dayMonth")}</span>
          {!open && <span className="line-clamp-1 text-sm text-text" lang={hebrewLang(rowText)}><bdi>{rowText}</bdi></span>}
        </span>
        <CaretDown size={16} aria-hidden="true" className={`shrink-0 text-primary transition-transform ${open ? "rotate-180" : ""}`} />
      </Pressable>
      </div>
      <div id="producer-posts-body" hidden={!open} className="space-y-4 pb-4">
        {[latest, ...older].map((p, i) => (
          <PostItem key={p.id} post={p} locale={locale} testId="producer-post" dated={i > 0} />
        ))}
      </div>
    </section>
  );
}
