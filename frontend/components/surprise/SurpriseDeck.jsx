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
import dynamic from "next/dynamic";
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
import usePersonalMatch from "@/lib/use-personal-match";
import { WindowLoading, windowChunk } from "@/components/ui/window-chunk";

const PersonalMatchSheet = dynamic(windowChunk(() => import("@/components/PersonalMatchSheet"), "PersonalMatchSheet"), { ssr: false, loading: WindowLoading });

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

/** No card to deal: everything is kept already, or there is nothing open.
 * @param {{ kept: boolean, inCity: boolean, onEverywhere: () => void }} props */
function NoCards({ kept, inCity, onEverywhere }) {
  const t = useTranslations("surprise");
  const tHome = useTranslations("home.producers");
  return (
    <Empty headingLevel={2} title={kept ? t("empty.all_kept") : t("empty.title")}
      action={inCity
        ? <Button variant="outlined" onClick={onEverywhere}>{t("place.whole_country")}</Button>
        : <Link href="/producers" className={buttonLook("outlined", "md")}>{tHome("all_businesses")}</Link>} />
  );
}

/** One round after another, for her town or the whole country.
 * @param {string | null} savedCity @param {import("@/lib/liked-cards").LikedCard[]} liked
 * @param {ReturnType<typeof usePersonalMatch>} match */
function useRounds(savedCity, liked, match) {
  const hydrated = useHydrated();
  const [everywhere, setEverywhere] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [round, setRound] = useState(0);
  const [seen, setSeen] = useState(/** @type {ReadonlySet<string>} */ (new Set()));
  const { profile, matchIds } = match;
  // One town: the one she answered now, else the one the site remembers.
  const town = profile?.city || savedCity;
  const city = everywhere ? null : town;
  const key = hydrated ? `${city ?? ""}|${attempt}` : null;
  const { data, error } = useKeyedRead(key, async () => ({ key, pool: await readDeck(city) }));
  // Cards that were read stay when reading them again (Back) fails.
  const pool = data?.key === key ? data?.pool : null;
  const ready = Boolean(pool) && match.settled;
  // Dealt once for each round: coming Back reads the lists again, and the card
  // she left on must not turn into another one.
  // New answers of «התאמה אישית» are a new round.
  const dealt = ready ? `${key}|${round}|${match.asked}|${JSON.stringify(profile)}` : "";
  const kept = new Set(liked.map((card) => card.key));
  const [cards] = useSeededState(dealt, () =>
    pool && ready ? dealRound(pool, {
      seen,
      liked: kept,
      known: new Set(getRecentlyViewedIds()),
      match: profile && { diet: profile.diet, allergens: profile.allergens, sellers: matchIds },
    }) : []);
  const again = () => setRound((count) => count + 1);
  return {
    cards, city, town, dealt, everywhere, ready, again,
    error: pool ? null : error,
    replaced: round > 0,
    // With no card dealt: she keeps everything there is, or took one off since.
    allKept: Boolean(pool?.length) && Boolean(pool?.every((item) => kept.has(item.key))),
    more: Boolean(pool?.some((item) => !kept.has(item.key))),
    retry: () => setAttempt((count) => count + 1),
    see: (/** @type {string} */ card) => setSeen((keys) => new Set(keys).add(card)),
    look: (/** @type {boolean} */ next) => { setEverywhere(next); again(); },
  };
}

/** @param {string} from @param {string} kind */
const opened = (from, kind) => trackEvent("surprise_opened", { from, kind });

/** Takes a card off «אהבתי», and says so when the browser did not let it. */
function useTakeOff() {
  const t = useTranslations("surprise.liked");
  return (/** @type {string} */ key) => {
    if (!removeLikedCard(key)) showToast.error(t("not_removed"));
  };
}

/** The pile itself, and what stands in its place while there is none.
 * @param {{ rounds: ReturnType<typeof useRounds> }} props */
function Round({ rounds }) {
  const t = useTranslations("surprise");
  const takeOff = useTakeOff();
  const { cards, city, dealt, error, ready, again, retry, see, look, more } = rounds;
  if (error) return <ListLoadError message={t("load_failed")} onRetry={retry} testId="surprise-error" />;
  // The room of the buttons and the count is padding: a margin would swallow the one of the quiz button under it.
  if (!ready) return <div className="pb-[6.75rem]"><SkeletonBlock as="div" watch className={`mx-auto w-full max-w-sm rounded-xl ${PILE}`} /></div>;
  if (cards.length === 0 && more) return <RoundOver few={false} onAgain={again} onEverywhere={() => look(true)} />;
  if (cards.length === 0) return <NoCards kept={rounds.allKept} inCity={Boolean(city)} onEverywhere={() => look(true)} />;

  /** @type {import("react").ComponentProps<typeof SwipeDeck>["onSwipe"]} */
  const onSwipe = (card, direction, place) => {
    const item = /** @type {import("@/lib/surprise-deck").DeckItem} */ (card);
    see(item.key);
    trackEvent("surprise_swiped", { direction, kind: item.type, place });
    if (direction === "left" || addLikedCard(item)) return true;
    showToast.error(t("liked.not_kept"));
    return false;
  };
  return (
    <SwipeDeck
      key={dealt}
      pileClass={PILE}
      takeFocus={rounds.replaced}
      cards={cards}
      renderCard={(item) => <DeckCardFace item={item} onOpen={() => opened("card", item.type)} />}
      onSwipe={onSwipe}
      onUndo={(item, direction) => { if (direction === "right") takeOff(item.key); }}
      done={<RoundOver few={Boolean(city) && cards.length < FEW_CARDS} onAgain={again} onEverywhere={() => look(true)} />}
      labels={{
        deck: t("deck.label"),
        pass: t("deck.pass"),
        keep: t("deck.keep"),
        undo: t("deck.undo"),
        place: (place, of) => t("deck.place", { place, of }),
        said: (direction, title) => t(`deck.said_${direction}`, { title }),
      }}
    />
  );
}

/** «התאמה אישית»: the four questions of /producers, here from the first day
 * (Sapir 02/01/2027; the list of businesses waits for 100 of them).
 * @param {{ match: ReturnType<typeof usePersonalMatch> }} props */
function MatchEntry({ match }) {
  const t = useTranslations("producers.personal_match");
  const { allergens = [], diet = "" } = match.profile ?? {};
  const avoids = allergens.length > 0 || diet === "gluten_free" || diet === "lactose_free";
  return (
    <div className="mt-2 text-center">
      <Button variant="outlined" size="sm" onClick={() => match.setOpen(true)} aria-haspopup="dialog" data-testid="surprise-match">
        {match.profile ? t("edit") : t("entry")}
      </Button>
      {avoids && <p className="mx-auto mt-2 max-w-sm text-sm text-fg-muted" data-testid="surprise-allergen-note">{t("allergen_note")}</p>}
      {match.open && <PersonalMatchSheet open profile={match.profile} onApply={match.apply} onClear={match.clear} onClose={() => match.setOpen(false)} />}
    </div>
  );
}

export default function SurpriseDeck() {
  const t = useTranslations("surprise");
  const tMatch = useTranslations("producers.personal_match");
  const match = usePersonalMatch({ noMatchText: tMatch("no_match"), failedText: tMatch("failed") });
  const savedCity = useUserCityInRender();
  const liked = useLikedCards();
  const takeOff = useTakeOff();
  const rounds = useRounds(savedCity, liked, match);
  useCountVisit(rounds.cards.length, Boolean(rounds.city));
  return (
    <div className="mx-auto max-w-7xl overflow-x-clip px-4 pt-4 pb-6" data-testid="surprise-page">
      <header className="mb-3 text-center">
        <PageTitle kind="tool">{t("title")}</PageTitle>
        <p className="mt-1 text-base text-fg-muted">{t("lead")}</p>
      </header>
      <Round rounds={rounds} />
      <MatchEntry match={match} />
      <PlaceLine city={rounds.town} everywhere={rounds.everywhere} onChange={rounds.look} />
      <LikedCards cards={liked} onOpen={(kind) => opened("liked", kind)} onRemove={takeOff} />
    </div>
  );
}
