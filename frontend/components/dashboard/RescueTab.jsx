// @ts-check
"use client";

/**
 * Module:   RescueTab
 * Purpose:  The owner's surprise bags screen, in the order of the day: the
 *           pickup code, what was not collected, today's bags with their
 *           orders, tomorrow, publishing, and last what is set once. With
 *           nothing out, publishing comes first and is already open.
 * Does NOT: take money or show who the buyer is. Handing a bag over needs
 *           four digits; the API deliberately returns no buyer identity.
 *           What to show is worked out in lib/rescue-day.js; the boxes are
 *           their own files beside this one. This file reads and acts.
 * Related:  backend GET /producers/me/rescue/orders · POST /rescue/orders/{id}/handed
 *           · POST /rescue/orders/{id}/no-show · POST /rescue/orders/{id}/paid (MEH-3897) · PUT /producers/me/rescue/typical-items
 * History:  MEH-2649 (creation, chunk 5 of the rescue-bags pilot MEH-2643)
 *           · MEH-3823 (allergens folded, «שווי הסל», publish first, 24-hour
 *           times) · MEH-4480 (23/12: today first, one card per bag, tomorrow
 *           as one summary, settings last; split into files)
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useCityLabel } from "@/lib/place-names-context";
import { Link as LocaleLink } from "@/i18n/navigation";

import api from "@/lib/api";
import { createOnce } from "@/lib/create-once";
import { israelToday } from "@/lib/israel-date";
import { addDays } from "@/lib/order-date";
import { israelWallClockToIso } from "@/lib/dates";
import {
  ListMySchedulesProducersMeRescueSchedulesGetResponse as SchedulesOut,
  MyPilotLocationsProducersMeRescuePilotLocationsGetResponse as PilotLocationsOut,
} from "@/lib/generated/api.zod";
import { detailToMessage, errorMessage, isUnverifiedEmailError } from "@/lib/errors";
import { agorotFromInput } from "@/lib/product-orders";
import { rescueDay } from "@/lib/rescue-day";
import { useOptionalAuth } from "@/lib/auth-context";
import { showToast } from "@/lib/toast";
import { useAskFirst } from "@/components/ui/use-ask-first";
import { useSeen } from "@/lib/use-seen";
import useIsraelToday, { useNow } from "@/lib/use-israel-today";
import RescueLeftoverCard from "@/components/dashboard/RescueLeftoverCard";
import RescueNotice from "@/components/dashboard/RescueNotice";
import RescuePublishForm from "@/components/dashboard/RescuePublishForm";
import RescueScheduleStrip from "@/components/dashboard/RescueScheduleStrip"; // MEH-3703
import RescueRatings from "@/components/dashboard/RescueRatings"; // MEH-4467
import RescueSettings from "@/components/dashboard/RescueSettings";
import RescueTodayCard, { RESCUE_CARD } from "@/components/dashboard/RescueTodayCard";
import { EMPTY_ITEM, itemPayload } from "@/components/dashboard/RescueItemFields"; // MEH-4421
import { SkeletonRows } from "@/components/Skeleton";
import Button, { buttonLook } from "@/components/ui/Button";
import Heading from "@/components/ui/Heading";
import FieldAction from "@/components/ui/FieldAction";
import ListLoadError from "@/components/ui/ListLoadError";
import Notice from "@/components/ui/Notice";
import SHARED from "@/lib/server-constants.json";
import { uiNames } from "@/components/ui/UiNames";

// MEH-2730: the boxes a message can belong to (see RescueNotice).
const AT = { code: "code", orders: "orders", cancel: "cancel", publish: "publish", items: "items", leftover: "leftover" };
const FORBIDDEN = 403;

/** The two values of «what is in the bag», as one string to compare. @param {string} items @param {string[]} allergens */
const contentsKey = (items, allergens) => JSON.stringify([items.trim(), [...allergens].sort()]);

/** What the loader stands for: the cards, or what is still missing below them. @param {{ loaded: boolean }} lists @param {{ quiet: boolean }} day */
const loaderFor = (lists, day) => (lists.loaded && !day.quiet ? "rest" : "cards");

/** @param {{ scheduleLabel?: string, guideLabel?: string }} props labels that live in namespaces the page reads */
export default function RescueTab({ scheduleLabel = "", guideLabel = "" }) {
  const today = useIsraelToday(); // MEH-3805: «מחר» becomes «היום» at midnight without a reload
  const now = useNow().getTime();
  const t = useTranslations("rescue.dashboard");
  const cityLabel = useCityLabel();
  const tItem = useTranslations("rescue.dashboard.item");
  const tError = useTranslations("error");
  const tLine = useTranslations("producer.detail.order_sheet.free_line"); // the order sheet asks for a price in the same words
  const tSection = useTranslations("dashboard.producer.section_errors");
  const tLocations = useTranslations("settings.locations");
  const tAsk = useTranslations("ask_first");
  const { ask, question } = useAskFirst();
  const emailUnverified = useOptionalAuth()?.user?.email_verified === false; // MEH-2918
  const [unverifiedHits, setUnverifiedHits] = useState(0);

  // The three lists the screen is built from. null = not read.
  const [lists, setLists] = useState(
    /** @type {{ loaded: boolean, failed: boolean, retrying?: boolean, orders: any[] | null, offers: any[] | null, schedules: any[] | null }} */ ({
      loaded: false, failed: false, orders: null, offers: null, schedules: null,
    }),
  );
  const [code, setCode] = useState("");
  const [busyId, setBusyId] = useState(/** @type {string | null} */ (null));
  const [notice, setNoticeState] = useState(/** @type {import("./RescueNotice").Notice} */ (null));
  const setNotice = (/** @type {string} */ at, /** @type {string} */ text, /** @type {{ error?: boolean, id?: string }} */ { error = true, id } = {}) =>
    setNoticeState({ at, id, text, error });
  const clearNotice = () => setNoticeState(null);
  // Two paths (MEH-2745). No response, 401, 429 and 5xx get the site's own
  // sentences (error.mapper.*, via errorMessage): the text in those comes
  // from the auth layer, slowapi or a proxy, not written for the owner.
  // Any other 4xx shows the server's own sentence — string, {code, message}
  // (the verified-email gate) or a 422 list — or the generic line. A raw
  // object here used to reach JSX as a child and could not render.
  const reason = (/** @type {any} */ err) => {
    const status = err?.response?.status;
    if (!err?.response || status === 401 || status === 429 || status >= 500) {
      return errorMessage(err, tError);
    }
    return detailToMessage(err.response.data?.detail) || t("failed");
  };

  // MEH-2752: no allergens = this business declared nothing. The save sends []
  // and the server stores null; see allergens.py for why [] must never persist.
  const [items, setItems] = useState("");
  const [allergens, setAllergens] = useState(/** @type {string[]} */ ([]));
  // What the server holds. null = the read failed: the two fields are hidden
  // then, or a save would write an empty list over what is stored.
  const [savedContents, setSavedContents] = useState(/** @type {string | null} */ (contentsKey("", [])));

  const typicalSeen = useSeen(null); // MEH-3625: the box list as the server sent it
  const { open: openContents } = typicalSeen;
  // guard-ok: null is the recorded failure; ListLoadError and a retry show then
  const loadContents = useCallback(() => api
    .get("/producers/me/rescue/typical-items")
    .then((r) => {
      const text = (r.data?.items || []).join(", ");
      const codes = r.data?.allergens || [];
      setItems(text);
      setAllergens(codes);
      setSavedContents(contentsKey(text, codes));
      openContents(r.data);
    })
    .catch(() => setSavedContents(null)), [openContents, setItems, setAllergens, setSavedContents]);

  const [item, setItem] = useState(EMPTY_ITEM); // MEH-4421: bag or one item
  const [form, setForm] = useState(
    /** @type {import("./RescuePublishForm").PublishForm} */ ({
      qty_total: 4,
      price: 15,
      // MEH-3823: «שווי הסל», optional. Empty sends no value, and buyers see
      // no struck price (worthAgorot shows one only above the price).
      worth: "",
      from: "18:00",
      to: "20:00",
      cancelMin: 30,
    }),
  );
  // With something out, the form waits behind its button.
  const [formOpen, setFormOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);

  // MEH-2678: the tab loads its own pickup points; the API lists the primary first.
  const [locations, setLocations] = useState(/** @type {any[]} */ ([]));
  // Known only after the list answers: the "add an address" box must not
  // flash while it loads, nor replace the form when the request failed.
  const [locationsLoaded, setLocationsLoaded] = useState(false);
  // MEH-3625: points that did not load are not «no point»: the screen says so,
  // and publishing waits for them.
  const [locationsFailed, setLocationsFailed] = useState(false);
  // MEH-2921: which of those points are in a town where bags are open. null =
  // not known (still loading, or the read failed): the form is not withheld
  // on a guess, the server still refuses a town outside the pilot.
  const [pilotIds, setPilotIds] = useState(/** @type {string[] | null} */ (null));
  // Answered (or failed) — until then the form waits, so an out-of-pilot
  // point never flashes a form it cannot submit (reviewer finding).
  const [pilotChecked, setPilotChecked] = useState(false);
  // The pickup point the publish form sends to, when there are several.
  const [pickedLocationId, setPickedLocationId] = useState("");
  const [businessName, setBusinessName] = useState("");
  // MEH-2784: the business status. null until it answers; the publish form
  // waits for it, so a pending business never sees a form it cannot submit
  // (the server 403s it, rescue.py:351).
  const [producerStatus, setProducerStatus] = useState(/** @type {string | null} */ (null));
  // Every first read has answered. Until then nothing is drawn under the
  // orders, or it would be pushed down when the blocks above it arrive.
  const [settled, setSettled] = useState(false);
  const [donating, setDonating] = useState(false);
  // MEH-2738: the bag whose «לבטל את הסל» question is open, and the one
  // being cancelled right now.
  const [askingOffer, setAskingOffer] = useState(/** @type {string | null} */ (null));
  const [cancellingOffer, setCancellingOffer] = useState(/** @type {string | null} */ (null));

  // The newest load. An older one shows nothing and waits for it, so a button
  // stays busy until the screen holds the answer its caller waited for.
  const latestLoad = useRef(/** @type {Promise<void> | null} */ (null));
  const load = useCallback(() => {
    /** @type {Promise<void>} */
    const run = Promise.allSettled([
      api.get("/producers/me/rescue/orders"),
      api.get("/producers/me/rescue/offers"),
      api.get("/producers/me/rescue/schedules"),
    ]).then(([orders, offers, schedules]) => {
      if (latestLoad.current !== run) return latestLoad.current ?? undefined;
      const rows = (/** @type {PromiseSettledResult<any>} */ r) => (r.status === "fulfilled" && Array.isArray(r.value.data) ? r.value.data : null);
      const routines = SchedulesOut.safeParse(rows(schedules)); // rule 19
      // A staff member reads the orders and is refused the rest: not a failure.
      const refused = (/** @type {PromiseSettledResult<any>} */ r) => r.status === "rejected" && r.reason?.response?.status === FORBIDDEN;
      // A list that failed keeps what was read before it: a bag or an order
      // never disappears because one request did.
      setLists((before) => ({
        loaded: true,
        failed: rows(orders) === null || (rows(offers) === null && !refused(offers)) || (!routines.success && !refused(schedules)),
        orders: rows(orders) ?? before.orders,
        offers: rows(offers) ?? before.offers,
        schedules: routines.success ? routines.data : before.schedules,
      }));
      return undefined;
    });
    latestLoad.current = run;
    return run;
  }, []);

  const loadLocations = useCallback(
    () =>
      api
        .get("/producers/me/locations")
        .then((r) => {
          setLocations(Array.isArray(r.data) ? r.data : []);
          setLocationsLoaded(true);
        })
        .catch(() => setLocationsFailed(true)),
    [],
  );

  // «נסו שוב» takes the error down while the new answer is on its way.
  const retryLists = () => {
    setLists((before) => ({ ...before, failed: false, retrying: true })); // the answer clears it
    load();
  };
  const retryLocations = () => {
    setLocationsFailed(false);
    loadLocations();
  };

  useEffect(() => {
    const reads = [load(), loadLocations()];
    reads.push(api
      .get("/producers/me/rescue/pilot-locations")
      .then((r) => {
        const parsed = PilotLocationsOut.safeParse(r.data);
        if (parsed.success) setPilotIds(parsed.data.location_ids.map(String));
      })
      .catch(() => { /* unknown pilot: the tab shows without pilot places; lib/api.js reported a 5xx */ })
      .finally(() => setPilotChecked(true)));
    reads.push(api
      .get("/producers/me")
      .then((r) => {
        setBusinessName(typeof r.data?.name === "string" ? r.data.name : "");
        setProducerStatus(typeof r.data?.status === "string" ? r.data.status : "unknown");
      })
      // A failed read hides the share button (no name). An unknown status falls back to the form; the server still guards.
      .catch(() => setProducerStatus("unknown")));
    reads.push(loadContents());
    Promise.allSettled(reads).then(() => setSettled(true));
  }, [load, loadLocations, loadContents]);

  // MEH-2784 (Sapir 6/11, option א׳): an unapproved business is told up
  // front, and gets no form. Pending reads «we are reviewing»; any other
  // non-approved status (draft, rejected, suspended) gets the server's line.
  const gated = producerStatus !== null && producerStatus !== "approved" && producerStatus !== "unknown";
  // A business that cannot publish has no routine to skip, only bags already out.
  const day = rescueDay({ ...lists, schedules: gated ? [] : lists.schedules, now, today });

  // The server counts what was not collected only once a window is over, so
  // the lists are read again when one ends while the screen is open.
  const endedSeen = useRef(/** @type {number | null} */ (null)); // null until the first lists arrive
  useEffect(() => {
    if (!lists.loaded) return;
    const more = endedSeen.current !== null && day.endedToday > endedSeen.current;
    endedSeen.current = day.endedToday;
    if (more) load();
  }, [day.endedToday, lists.loaded, load]);

  async function act(/** @type {any} */ order, /** @type {() => Promise<unknown>} */ call, at = AT.orders, asked = false) {
    setBusyId(order.id);
    clearNotice();
    try {
      await call();
      await load();
    } catch (err) {
      // After a question in a dialog the card may be scrolled away: a toast.
      if (asked) showToast.error(reason(err));
      else setNotice(at, reason(err), at === AT.orders ? { id: String(order.offer_id) } : {});
    } finally {
      setBusyId(null);
    }
  }
  const mark = (/** @type {any} */ order, /** @type {"handed" | "no-show"} */ what, at = AT.orders) =>
    act(order, () => api.post(`/rescue/orders/${order.id}/${what}`), at, what === "no-show");
  /** @type {import("./RescueOrderRow").OrderActions} */
  const actions = {
    busyId,
    handOver: (o) => mark(o, "handed"),
    noShow: (o) => ask({ title: tAsk("no_show.title"), body: tAsk("no_show.body_bag"), confirm: tAsk("no_show.confirm"), run: () => mark(o, "no-show") }),
    // MEH-3897: its own literal path, so the route's caller is greppable.
    markPaid: (o, paid) => act(o, () => api.post(`/rescue/orders/${o.id}/paid`, { paid })),
  };

  function handByCode() {
    const match = day.cards.flatMap((c) => c.orders).find((o) => o.pickup_code === code.trim() && o.status === "reserved");
    if (!match) {
      setNotice(AT.code, t("code_not_found"));
      return;
    }
    setCode("");
    mark(match, "handed", AT.code);
  }

  const contentsChanged = savedContents !== null && contentsKey(items, allergens) !== savedContents;
  async function putContents() {
    const payload = {
      items: items.split(",").map((s) => s.trim()).filter(Boolean),
      // Nothing ticked is sent as [] and the server stores NULL: ticking
      // nothing is not a claim that the bag contains none of them.
      allergens,
    };
    typicalSeen.saved(payload, await api.put("/producers/me/rescue/typical-items", typicalSeen.add(payload)));
    setSavedContents(contentsKey(items, allergens));
  }
  // The weekly bags show the same contents, so what was typed on this screen is
  // kept when a link leaves it. Best effort: there is no screen left to say it failed on.
  const keepContents = () => { if (contentsChanged) putContents().catch(() => { /* best effort when a link leaves the screen: there is no screen left to say it failed on */ }); };
  async function saveItems() {
    clearNotice();
    try {
      await putContents();
      setNotice(AT.items, t("items_saved"), { error: false });
    } catch (err) {
      setNotice(AT.items, reason(err));
    }
  }

  // A bag publishes the full address, so the server accepts only a point
  // marked exact; an approximate one would be refused with a 422.
  const exactLocation = locations.find((l) => l.location_precision === "exact");
  // MEH-2921 (c): the points bags can go out from — exact AND in a pilot
  // town — and the one the business picked; the first (the primary) until it
  // picks another (several branches, 04/12).
  const publishLocations = locations.filter(
    (l) => l.location_precision === "exact" && (pilotIds === null || pilotIds.includes(String(l.id))),
  );
  const publishLocation =
    publishLocations.find((l) => String(l.id) === pickedLocationId) ?? publishLocations[0];
  // A bag names its point only when the business has more than one.
  const pointName = (/** @type {any} */ id) => {
    if (locations.length < 2) return "";
    const l = locations.find((x) => String(x.id) === String(id));
    return l ? l.label || l.address || "" : "";
  };

  async function publish(dayOffset = 0) {
    clearNotice();
    const location = publishLocation;
    if (!location) {
      setNotice(AT.publish, t("no_location"));
      return;
    }
    // An emptied price field is not a free bag: only a typed 0 is.
    const priceAgorot = agorotFromInput(form.price);
    const worthAsked = agorotFromInput(form.worth) || 0; // empty or unreadable: no worth is claimed
    if (priceAgorot === null || Number.isNaN(priceAgorot)) {
      setNotice(AT.publish, tLine("error_price"));
      return;
    }
    // MEH-3702: the day and the hours on the Israel clock, not the device's —
    // a device on another zone sent the hours off by its own offset.
    // eslint-disable-next-line no-restricted-syntax -- MEH-3861: inside publish(), a click handler after hydration
    const date = addDays(israelToday(), dayOffset);
    const iso = (/** @type {string} */ hhmm) => israelWallClockToIso(`${date}T${hhmm}`);
    // MEH-2722: the business picks how long before pickup free cancellation
    // ends (Sapir 6/11); half an hour is the default and the old fixed value.
    const cancelUntil = new Date(new Date(iso(form.from)).getTime() - Number(form.cancelMin) * 60000).toISOString();
    const isItem = item.kind === "item";
    setPublishing(true);
    try {
      // What the buyers will read is saved first, so no bag goes out with the
      // old list.
      if (contentsChanged && !isItem) await putContents();
      const body = {
        producer_location_id: location.id,
        date, // Israel calendar day, not UTC (MEH-2678)
        qty_total: Number(form.qty_total),
        price_agorot: priceAgorot,
        pickup_start: iso(form.from),
        pickup_end: iso(form.to),
        cancel_until: cancelUntil,
        // Buyers see a worth only above the price (worthAgorot), so one at
        // or below it is not sent at all.
        ...(!isItem && worthAsked > priceAgorot ? { value_min_agorot: worthAsked } : {}),
        ...itemPayload(item),
      };
      await createOnce("rescue_offer", body, (once) => api.post("/rescue/offers", body, once));
      setItem(EMPTY_ITEM);
      await load();
      setFormOpen(false);
      setNotice(AT.publish, isItem ? tItem("published") : t("published"), { error: false });
    } catch (err) {
      // MEH-2918: one email notice, not the 403 text beside it a second time.
      if (isUnverifiedEmailError(err)) {
        clearNotice();
        setUnverifiedHits((h) => h + 1);
      } else setNotice(AT.publish, reason(err));
    } finally {
      setPublishing(false);
    }
  }

  // MEH-2738: the business cancels a bag. The server cancels every open
  // reservation with it and emails each buyer.
  async function cancelOffer(/** @type {string} */ offerId) {
    setCancellingOffer(offerId);
    clearNotice();
    try {
      await api.post(`/rescue/offers/${offerId}/cancel`);
      await load();
    } catch (err) {
      setNotice(AT.cancel, reason(err), { id: String(offerId) });
    } finally {
      setAskingOffer(null);
      setCancellingOffer(null);
    }
  }
  /** @type {import("./RescueOfferCancel").CancelState} */
  const cancel = {
    asking: askingOffer,
    busy: cancellingOffer,
    ask: (id) => {
      clearNotice();
      setAskingOffer(id);
    },
    confirm: cancelOffer,
  };

  // `total` bags spread over today's offers in order, each capped at its own
  // leftover. A set, not an increment, so 0 undoes the report.
  async function markDonated(/** @type {number} */ total) {
    setDonating(true);
    clearNotice();
    try {
      let rest = total;
      for (const o of day.leftovers) {
        const qty = Math.min(Number(o.leftover), rest);
        rest -= qty;
        await api.put(`/producers/me/rescue/offers/${o.id}/donated`, { qty });
      }
    } catch (err) {
      setNotice(AT.leftover, reason(err));
    } finally {
      // Reload even after a failure: earlier offers in the loop may already
      // be saved, and the box must show what the server holds.
      await load();
      setDonating(false);
    }
  }

  const contents = savedContents === null ? null : { items, allergens, setItems, setAllergens };
  const canPublish =
    producerStatus !== null && !gated && !(locationsLoaded && (!exactLocation || !pilotChecked || !publishLocation));
  const formShown = canPublish && lists.loaded && (day.quiet || formOpen);
  // The bag's contents are edited in one place at a time.
  const contentsInForm = formShown && item.kind !== "item";

  // The message after a publish takes the focus: the button that was pressed
  // is gone with the form.
  const publishedRef = useRef(/** @type {HTMLElement | null} */ (null));
  const published = notice?.at === AT.publish && !notice.error;
  useEffect(() => {
    if (published) publishedRef.current?.focus();
  }, [published]);

  const publishBlock = !settled ? null : gated ? (
    producerStatus === "pending" && (
      <section className={`${RESCUE_CARD} space-y-2`}>
        <Heading level={2} size={3}>{t("publish_title")}</Heading>
        <p className="text-sm text-fg-muted">{t("pending_form_note")}</p>
      </section>
    )
  ) : locationsLoaded && !exactLocation ? (
    // MEH-2702: say what is missing up front, instead of an error after «לפרסם».
    <section className={`${RESCUE_CARD} space-y-3`} data-testid="rescue-needs-address">
      <p className="text-sm text-text">{uiNames(t("needs_address"))}</p>
      <p className="text-sm text-fg-muted">{t("needs_address_privacy")}</p>
      <LocaleLink href="/producer/dashboard/edit#locations" data-testid="rescue-needs-address-link" className={`${buttonLook()} w-full`}>
        {t("needs_address_cta")}
      </LocaleLink>
    </section>
  ) : locationsLoaded && !pilotChecked ? null : locationsLoaded && !publishLocation ? (
    // MEH-2921 (c): exact point, but its town is not open for bags yet.
    <section className={`${RESCUE_CARD} space-y-2`} data-testid="rescue-not-in-pilot">
      <Heading level={2} size={3}>{t("publish_title")}</Heading>
      <p className="text-sm text-text">{t("not_in_pilot", { city: cityLabel(exactLocation?.city) || "" })}</p>
    </section>
  ) : (
    <div className="space-y-3">
      {locationsFailed && (
        <ListLoadError message={tLocations("load_failed")} onRetry={retryLocations} testId="rescue-locations-error" className="py-2" />
      )}
      {!day.quiet && (
        <Button variant="outlined" onClick={() => { clearNotice(); setFormOpen((v) => !v); }} aria-expanded={formOpen} aria-controls="rescue-publish-form" data-testid="rescue-publish-open" className="w-full">
          {t("publish_title")}
        </Button>
      )}
      {published && <RescueNotice ref={publishedRef} notice={notice} at={AT.publish} />}
      {formShown && (
        <RescuePublishForm
          titled={day.quiet}
          form={form}
          setForm={setForm}
          item={item}
          setItem={setItem}
          contents={contents}
          points={publishLocations}
          pointId={String(publishLocation?.id ?? "")}
          setPointId={setPickedLocationId}
          busy={publishing}
          ready={locationsLoaded}
          onPublish={publish}
          onLeave={keepContents}
          emailNotice={emailUnverified || unverifiedHits > 0}
          unverifiedHits={unverifiedHits}
          notice={published ? null : notice}
        />
      )}
    </div>
  );

  const tomorrowBlock = settled && (
    <RescueScheduleStrip tomorrow={day.tomorrow} today={today} pointName={pointName} onChanged={load} actions={actions} cancel={cancel} notice={notice} />
  );
  // Nothing of today's to show: what is next takes the wide column.
  const nothingToday = lists.loaded && !lists.failed && !lists.retrying && !day.quiet && day.cards.length === 0 && day.leftoverTotal === 0;

  return (
    <div data-testid="rescue-tab" className="space-y-6">
      {question}
      {day.quiet && <p className="-mt-5 text-sm text-fg-muted" data-testid="rescue-lead">{t("lead")}</p>}
      {gated &&
        (producerStatus === "pending" ? (
          <Notice tone="warning" data-testid="rescue-pending-banner" role="status">
            <p className="font-semibold text-text">{t("pending_title")}</p>
            <p className="text-sm text-text">{t("pending_body")}</p>
          </Notice>
        ) : (
          <p data-testid="rescue-not-approved" role="status" className="text-sm text-text">
            {t("not_approved")}
          </p>
        ))}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:gap-8 lg:items-start">
        <div className="space-y-5 min-w-0" data-testid="rescue-today">
          {lists.failed && (
            <ListLoadError message={t("load_failed")} onRetry={retryLists} testId="rescue-load-failed" retryTestId="rescue-load-retry" className="py-2" />
          )}
          {day.quiet && publishBlock}
          {(day.handingOver || notice?.at === AT.code) && (
            <form
              className="space-y-2"
              data-notice-scope="code"
              data-testid="rescue-code-box"
              onSubmit={(e) => {
                e.preventDefault();
                handByCode();
              }}
            >
              <FieldAction
                id="rescue-code"
                label={t("code_label")}
                labelAbove
                code
                action={t("hand_over")}
                actionTestId="rescue-code-submit"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                inputMode="numeric"
                autoComplete="off"
                maxLength={SHARED.pickup_code_digits}
                dir="ltr"
                placeholder={t("code_placeholder")}
                data-testid="rescue-code-input"
              />
              <RescueNotice notice={notice} at={AT.code} />
            </form>
          )}
          {day.cards.length > 0 && day.ordersRead && (
            <p className="!mt-2 text-sm text-text" data-testid="rescue-counters">
              {/* Whole keys, so the unused-key scan can read them. */}
              {[["reserved", "counter.reserved"], ["handed", "counter.handed"], ["no_show", "counter.no_show"]].map(([k, key], i) => (
                <span key={k}>
                  {i > 0 && " · "}
                  <b data-testid={`rescue-counter-${k}`}>{day.counters[/** @type {"reserved" | "handed" | "no_show"} */ (k)]}</b> {t(key, { count: day.counters[/** @type {"reserved" | "handed" | "no_show"} */ (k)] })}
                </span>
              ))}
            </p>
          )}
          {/* MEH-2703: only once a window closed and something was not
              collected; before that a bag may still be reserved or picked up. */}
          {day.leftoverTotal > 0 && (
            <RescueLeftoverCard
              total={day.leftoverTotal}
              donated={day.donatedTotal}
              businessName={businessName}
              // MEH-2702, MEH-2921: the town the bags go out from.
              city={(publishLocation ?? exactLocation)?.city}
              busy={donating}
              onDonated={markDonated}
              notice={notice}
            />
          )}
          {day.cards.map((card) => (
            <RescueTodayCard key={card.id} card={card} place={pointName(card.offer?.producer_location_id)} actions={actions} cancel={cancel} notice={notice} />
          ))}
          {/* MEH-3180: past bags still waiting for «אשר מסירה» or «לא הגיע». */}
          {day.earlier.map((card) => (
            <RescueTodayCard key={card.id} card={card} place="" actions={actions} cancel={cancel} notice={notice} />
          ))}
          {/* After today's cards, so nothing moves when it goes.
              data-route-loader: the site footer waits while this shows (MEH-3878). */}
          {/* Two loaders, not one that moves: once cards take the first one's place,
              another (new, by its key) waits below them for the rest. */}
          {!settled && <div key={loaderFor(lists, day)} data-route-loader=""><SkeletonRows count={1} lines={2} className="" label={t("loading")} testId="rescue-loading" /></div>}
          {nothingToday && tomorrowBlock}
          {nothingToday && publishBlock}
        </div>
        <div className="space-y-6 min-w-0">
          {!nothingToday && tomorrowBlock}
          {!nothingToday && !day.quiet && publishBlock}
          {settled && savedContents === null && (
            <ListLoadError message={tSection("tools")} onRetry={loadContents} testId="rescue-items-error" className="py-2" />
          )}
          {settled && <RescueRatings />}
          {settled && (
            <RescueSettings
              contents={contentsInForm ? null : contents}
              savedItems={savedContents === null ? "" : JSON.parse(savedContents)[0]}
              onSave={saveItems}
              onLeave={keepContents}
              schedules={lists.schedules}
              scheduleLabel={scheduleLabel}
              guideLabel={guideLabel}
              notice={notice}
            />
          )}
        </div>
      </div>
    </div>
  );
}
