// @ts-check
"use client";

/**
 * Module:   ProducerPosts
 * Purpose:  «עדכונים מבית העסק» on a business page: the newest update the
 *           business wrote, with its photo and day, and the older live ones
 *           folded under «עוד עדכונים».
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
 *           Google Business Profile «Updates» pattern.
 */

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import ImageWithFallback from "@/components/ImageWithFallback";
import SectionHeading from "@/components/ui/SectionHeading";
import Card from "@/components/ui/Card";
import ShowMore from "@/components/ui/ShowMore";
import Divided from "@/components/ui/Divided";
import { formatDate } from "@/lib/format-date";
import { parseNaiveUtc } from "@/lib/dates";
import { hebrewLang } from "@/lib/hebrew-lang";

/** @typedef {{ id: string, body: string, image_url?: string | null, created_at: string }} Post */

/** @param {{ post: Post, locale: string, testId: string }} props */
function PostItem({ post, locale, testId }) {
  const created = parseNaiveUtc(post.created_at);
  return (
    <article className="flex gap-3" data-testid={testId}>
      {post.image_url && (
        <div className="relative w-20 h-20 sm:w-24 sm:h-24 shrink-0 overflow-hidden rounded-md border border-border">
          <ImageWithFallback src={post.image_url} alt="" fill sizes="96px" className="object-cover" />
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-text/85 leading-relaxed whitespace-pre-line break-words" lang={hebrewLang(post.body)}>{post.body}</p>
        <p className="text-xs text-fg-muted mt-1">
          {/* The API sends naive UTC; dateTime gets the real instant (with Z). */}
          <time dateTime={created?.toISOString()}>{formatDate(created, locale, "dayMonth")}</time>
        </p>
      </div>
    </article>
  );
}

/** @param {{ posts?: Post[] | null }} props */
export default function ProducerPosts({ posts }) {
  const t = useTranslations("producer.detail.posts");
  const tProducts = useTranslations("producer.detail.sections.products");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  if (!posts || posts.length === 0) return null;
  const [latest, ...older] = posts;
  return (
    <section
      id="section-posts"
      className="mt-8 scroll-mt-[calc(var(--chrome-top,82px)_+_var(--section-nav-h,68px))]"
      data-testid="producer-posts"
    >
      <SectionHeading size="content" className="mb-3">
        {t("heading")}
      </SectionHeading>
      <Card>
        <PostItem post={latest} locale={locale} testId="producer-post-latest" />
        {older.length > 0 && (
          <>
            {/* Always in the page, so aria-controls points at a real element. */}
            <Divided
              id="producer-posts-older"
              hidden={!open}
              className="mt-4 space-y-4"
            >
              {older.map((p) => (
                <PostItem key={p.id} post={p} locale={locale} testId="producer-post-older" />
              ))}
            </Divided>
            <div className="mt-3">
              <ShowMore
                size="inline"
                expanded={open}
                onClick={() => setOpen((v) => !v)}
                label={open ? tProducts("show_less") : t("more", { count: older.length })}
                aria-controls="producer-posts-older"
                data-testid="producer-posts-more"
              />
            </div>
          </>
        )}
      </Card>
    </section>
  );
}
