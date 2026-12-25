// @ts-check
/**
 * Module:   story-page
 * Purpose:  /stories/<slug> (MEH-3994): one long-form story about one real
 *           business, ending with that business's card and a link to its page.
 *           Only published stories in lib/stories.js are built; any other slug
 *           is a 404.
 * Touches:  GET /producers/by-slug/<slug> (server, 60 s cache, fail-soft: a
 *           failed read drops the card, never the story).
 * Does NOT: hold copy (messages `stories.items.<slug>`), decide what is
 *           published (lib/stories.js), or show a date or a reading time —
 *           stories are not issues (BRAND.md §3, no time-stamped framing).
 * Related:  components/GuideArticle.jsx (GuideBlocks, the shared body
 *           renderer), lib/guide-metadata.js (SEO), app/[locale]/[slug]/page.js:34
 *           (the by-slug read this mirrors).
 * History:  MEH-3994 (creation).
 */
import { notFoundMetadata } from "@/lib/not-found-metadata";
import Image from "next/image";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { GuideBlocks } from "@/components/GuideArticle";
import ProducerCard from "@/components/ProducerCard";
import ReadingProgress from "@/components/ReadingProgress";
import { Link } from "@/i18n/navigation";
import { buildGuideBlocks } from "@/lib/guide-blocks";
import { buildGuideMetadata } from "@/lib/guide-metadata";
import { optimizeCloudinary } from "@/lib/cloudinary";
import { API_URL } from "@/lib/env";
import { serverFetch } from "@/lib/server-fetch";
import { publishedStories, storyBySlug, storyPath } from "@/lib/stories";
import PageTitle from "@/components/ui/PageTitle";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-3994: only the published stories exist; every other slug gets a 404
// from the page itself (see StoryPage), since `dynamicParams` is not
// supported under cacheComponents.

/** Cover width: the article column at 2× for a phone, capped by the helper. */
const COVER_WIDTH = 1200;
const BY_SLUG_TIMEOUT_MS = 2500;

export function generateStaticParams() {
  return publishedStories().map((s) => ({ slug: s.slug }));
}

/** @param {{ params: Promise<{ locale: string, slug: string }> }} props */
export async function generateMetadata({ params }) {
  const { locale, slug } = await params;
  const story = storyBySlug(slug);
  // Without its own metadata an unknown address kept the home page's title
  // and «index, follow» beside the 404.
  if (!story) return notFoundMetadata(locale);
  return buildGuideMetadata(locale, { namespace: story.namespace, path: storyPath(story) });
}

/**
 * The business the story ends on. A failed read (timeout, 5xx) returns
 * `{ producer: null, missing: false }`: the story still renders, with the
 * plain link and no card. Only a definite 404 says the business is not there
 * (`missing: true`), and then the page drops the link too, since it would
 * lead to a 404 (MEH-4300: on staging the farm does not exist, and the link
 * crawl went red once the home card made this page reachable).
 * @param {string} slug
 * @returns {Promise<{ producer: any, missing: boolean }>}
 */
async function getStoryProducer(slug) {
  try {
    const res = await serverFetch(
      `${API_URL}/producers/by-slug/${encodeURIComponent(slug)}`,
      { next: { revalidate: 60 } },
      { timeoutMs: BY_SLUG_TIMEOUT_MS, retries: 0 },
    );
    if (res.ok) return { producer: await res.json(), missing: false };
    return { producer: null, missing: res.status === 404 };
  } catch {
    // MEH-3994: the card is a garnish on the story — never cost the page.
    return { producer: null, missing: false };
  }
}

/** @param {{ params: Promise<{ locale: string, slug: string }> }} props */
export default async function StoryPage({ params }) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const story = storyBySlug(slug);
  // A real 404 status. DO NOT add `await connection()` before it: the status
  // becomes 200 (see the same note in app/[locale]/layout.js).
  if (!story) notFound();
  const t = await getTranslations({ locale, namespace: story.namespace });
  // Same words as the surprise-bag page's link to its business — one key.
  const tLink = await getTranslations({ locale, namespace: "rescue.offer_page" });
  const { producer, missing } = await getStoryProducer(story.producerSlug);
  const producerName = producer?.name ?? t("producer_name");

  return (
    <section className="min-h-svh bg-background text-text">
      <article className="read-lines max-w-read-page mx-auto px-4 sm:px-6 py-10 sm:py-14">
        <ReadingProgress />
        <div className="relative w-full aspect-[4/3] sm:aspect-[16/9] overflow-hidden rounded-xl mb-8">
          <Image
            src={optimizeCloudinary(story.coverImage, { width: COVER_WIDTH })}
            alt={t("cover_alt")}
            fill
            sizes="(min-width: 768px) 768px, 100vw"
            className="object-cover"
            priority
          />
        </div>
        <header className="mb-8 sm:mb-10">
          <span className="flex items-center gap-3 font-medium text-2xs text-accent mb-2">
            {t("eyebrow")}
            <span className="inline-block w-8 h-px bg-accent" aria-hidden="true" />
          </span>
          <PageTitle kind="page" tone="primary" className="mb-3">
            {t("title")}
          </PageTitle>
          <p className="text-lg leading-relaxed text-fg-muted">{t("preview")}</p>
        </header>

        <GuideBlocks blocks={buildGuideBlocks(story.structure, t)} />

        <footer className="mt-12 border-t border-border pt-8" data-testid="story-producer">
          {producer ? (
            <div className="max-w-sm mb-4">
              <ProducerCard producer={producer} referrer="story" />
            </div>
          ) : null}
          {missing ? null : (
            <Link
              href={`/${story.producerSlug}`}
              className="inline-flex items-center min-h-touch font-semibold text-primary hover:underline"
            >
              {tLink("business_link", { name: producerName })}
            </Link>
          )}
        </footer>
      </article>
    </section>
  );
}
