// @ts-check
"use client";

/**
 * Module:   SurpriseDeck
 * Purpose:  The page «הפתיעו אותי»: rounds of cards to swipe, from everything
 *           the site sells, and under them what she liked.
 * States:   loading · failed (retry) · nothing to show · a round · its end
 *           (another round; the whole country when a town has few cards).
 * Touches:  lib/surprise-deck.js (reads), lib/liked-cards.js (this browser),
 *           PostHog: surprise_viewed, surprise_swiped, surprise_opened.
 * Does NOT: order, reserve or join. That happens on the page a card opens.
 * Related:  components/ui/SwipeDeck.jsx, app/[locale]/surprise/page.js.
 * History:  02/01/2027 (creation; plan approved by Sapir the same day).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import Button, { buttonLook } from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import Heading from "@/components/ui/Heading";
import ListLoadError from "@/components/ui/ListLoadError";
import PageTitle from "@/components/ui/PageTitle";
import Pressable from "@/components/ui/Pressable";
import SwipeDeck from "@/components/ui/SwipeDeck";
import { SkeletonBlock } from "@/components/Skeleton";
import DeckCardFace from "@/components/surprise/DeckCardFace";
import LikedCards from "@/components/surprise/LikedCards";
import { Link } from "@/i18n/navigation";
import { trackEvent } from "@/lib/analytics";
import { addLikedCard, parseLikedCards, readLikedCards, removeLikedCard } from "@/lib/liked-cards";
import { useCityLabel } from "@/lib/place-names-context";
import { getRecentlyViewedIds } from "@/lib/recently-viewed";
import { dealRound, FEW_CARDS, readDeck } from "@/lib/surprise-deck";
import { showToast } from "@/lib/toast";
import { useHydrated, useStoredValue } from "@/lib/use-client-store";
import { useNow } from "@/lib/use-israel-today";
import { useKeyedRead } from "@/lib/use-keyed-read";
import { useSeededState } from "@/lib/use-seeded-state";
// eslint-disable-next-line structural/saved-city-render -- the line that names the city has its room from the first paint, and the cards wait for their read anyway
import { useUserCityInRender } from "@/lib/use-user-city";

// EmptyState is not fully typed: its destructured props read as required.
const Empty = /** @type {any} */ (EmptyState);

/** On a phone the title, a card and its buttons fit above the bottom bar (304px
 * is all the rest); the skeleton has the same height, so nothing moves. */
const PILE = "h-[clamp(20rem,calc(100svh-19rem),30rem)]";

/** What this browser kept, as cards. */
function useLikedCards() {
  const stored = useStoredValue(readLikedCards, "");
  const now = useNow();
  return useMemo(() => (now ? parseLikedCards(stored, now.getTime()) : []), [stored, now]);
}

/** One «viewed» for each visit, once there are cards. @param {number} count @param {boolean} inCity */
function useCountVisit(count, inCity) {
  const counted = useRef(false);
  useEffect(() => {
    if (counted.current || count === 0) return;
    counted.current = true;
    trackEvent("surprise_viewed", { cards: count, in_city: inCity });
  }, [count, inCity]);
}

/** The whole country, or only her town. @param {{ city: string | null, everywhere: boolean, onChange: (everywhere: boolean) => void }} props */
function PlaceLine({ city, everywhere, onChange }) {
  const t = useTranslations("surprise");
  const cityLabel = useCityLabel();
  const name = cityLabel(city);
  return (
    <p className="mt-2 flex min-h-touch flex-wrap items-center justify-center gap-x-2 text-sm text-fg-muted" data-testid="surprise-place">
      {city && (
        <>
          <span>{everywhere ? t("place.everywhere") : t("place.in_city", { city: name })}</span>
          <Pressable tapArea onClick={() => onChange(!everywhere)} className="rounded font-medium text-primary text-link focus-ring">
            {everywhere ? t("place.only_city", { city: name }) : t("place.whole_country")}
          </Pressable>
        </>
      )}
    </p>
  );
}

/** @param {{ few: boolean, onAgain: () => void, onEverywhere: () => void }} props */
function RoundOver({ few, onAgain, onEverywhere }) {
  const t = useTranslations("surprise");
  return (
    <div className="flex flex-col items-center gap-4">
      <Heading level={2} size={3}>{t("over.title")}</Heading>
      <Button onClick={few ? onEverywhere : onAgain} data-testid={few ? "surprise-everywhere" : "surprise-again"}>
        {few ? t("place.whole_country") : t("over.again")}
      </Button>
    </div>
  );
}

export default function SurpriseDeck() {
  const t = useTranslations("surprise");
  const tHome = useTranslations("home.producers");
  const savedCity = useUserCityInRender();
  const hydrated = useHydrated();
  const [everywhere, setEverywhere] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [round, setRound] = useState(0);
  const [seen, setSeen] = useState(/** @type {ReadonlySet<string>} */ (new Set()));
  const liked = useLikedCards();
  const city = everywhere ? null : savedCity;
  const key = hydrated ? `${city ?? ""}|${attempt}` : null;
  const { data: pool, error, loading } = useKeyedRead(key, () => readDeck(city));
  const ready = !loading && !error && pool !== null;
  // Dealt once for each round: coming Back reads the lists again, and the card
  // she left on must not turn into another one.
  const dealt = ready ? `${key}|${round}` : "";
  const [cards] = useSeededState(dealt, () =>
    ready ? dealRound(pool, { seen, liked: new Set(liked.map((card) => card.key)), known: new Set(getRecentlyViewedIds()) }) : []);
  useCountVisit(cards.length, Boolean(city));

  /** @type {import("react").ComponentProps<typeof SwipeDeck>["onSwipe"]} */
  const onSwipe = (card, direction, place) => {
    const item = /** @type {import("@/lib/surprise-deck").DeckItem} */ (card);
    setSeen((keys) => new Set(keys).add(item.key));
    trackEvent("surprise_swiped", { direction, kind: item.type, place });
    if (direction === "right" && !addLikedCard(item)) showToast.error(t("liked.not_kept"));
  };
  /** @param {string} from @param {string} kind */
  const opened = (from, kind) => trackEvent("surprise_opened", { from, kind });
  /** @param {boolean} next */
  const look = (next) => { setEverywhere(next); setRound((count) => count + 1); };

  return (
    <div className="mx-auto max-w-7xl overflow-x-clip px-4 pt-4 pb-6" data-testid="surprise-page">
      <header className="mb-3 text-center">
        <PageTitle kind="tool">{t("title")}</PageTitle>
        <p className="mt-1 text-base text-fg-muted">{t("lead")}</p>
      </header>
      {error ? (
        <ListLoadError message={t("load_failed")} onRetry={() => setAttempt((count) => count + 1)} testId="surprise-error" />
      ) : !ready ? (
        <SkeletonBlock watch className={`mx-auto w-full max-w-sm rounded-xl ${PILE}`} />
      ) : cards.length === 0 ? (
        <Empty headingLevel={2} title={liked.length > 0 ? t("empty.all_kept") : t("empty.title")}
          action={city
            ? <Button variant="outlined" onClick={() => look(true)}>{t("place.whole_country")}</Button>
            : <Link href="/producers" className={buttonLook("outlined", "md")}>{tHome("all_businesses")}</Link>} />
      ) : (
        <SwipeDeck
          key={dealt}
          pileClass={PILE}
          cards={cards}
          renderCard={(item) => <DeckCardFace item={item} onOpen={() => opened("card", item.type)} />}
          onSwipe={onSwipe}
          onUndo={(item, direction) => { if (direction === "right") removeLikedCard(item.key); }}
          done={<RoundOver few={Boolean(city) && cards.length < FEW_CARDS} onAgain={() => setRound((count) => count + 1)} onEverywhere={() => look(true)} />}
          labels={{
            deck: t("deck.label"),
            pass: t("deck.pass"),
            keep: t("deck.keep"),
            undo: t("deck.undo"),
            place: (place, of) => t("deck.place", { place, of }),
            said: (direction, title) => t(`deck.said_${direction}`, { title }),
          }}
        />
      )}
      <PlaceLine city={savedCity} everywhere={everywhere} onChange={look} />
      <LikedCards cards={liked} onOpen={(kind) => opened("liked", kind)} onRemove={removeLikedCard} />
    </div>
  );
}
