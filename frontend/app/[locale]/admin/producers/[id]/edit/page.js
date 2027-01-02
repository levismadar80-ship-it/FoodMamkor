// @ts-check
"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { useRouter } from "@/i18n/navigation";
import { useLocale, useTranslations } from "next-intl";
import { formatDate } from "@/lib/format-date";
import { useAuth } from "@/lib/auth-context";
import api from "@/lib/api";
import { useApi } from "@/lib/use-api";
import AdminProductImport from "@/components/admin/AdminProductImport";
import AdminCatalogPlatform from "@/components/admin/AdminCatalogPlatform";
import ProductOrganizer from "@/components/ProductOrganizer";
import ProducerForm from "@/components/admin/ProducerForm";
import DraftProductsPanel from "@/components/admin/DraftProductsPanel";
import AdminProductImagesPanel from "@/components/admin/AdminProductImagesPanel";
import AdminLoadError from "@/components/admin/AdminLoadError";
import AdminDeliveryPaymentPanel, {
  useUnsavedSections,
} from "@/components/admin/AdminDeliveryPaymentPanel";
import PageFillPanel from "@/components/PageFillPanel"; // MEH-3483
import AdminAboutFieldHints from "@/components/admin/AdminAboutFieldHints"; // MEH-3953
import { showToast } from "@/lib/toast";
import AccountLinkPanel from "@/components/admin/AccountLinkPanel"; // MEH-4273
import TestBusinessToggle from "@/components/admin/TestBusinessToggle"; // MEH-2952
import DraftPreviewLinkPanel from "@/components/admin/DraftPreviewLinkPanel";
import ReviewLinkPanel from "@/components/admin/ReviewLinkPanel";
import PublishWithConsentPanel from "@/components/admin/PublishWithConsentPanel";
import AdminSocialConsentToggle from "@/components/admin/AdminSocialConsentToggle"; // MEH-3326

import { SkeletonForm } from "@/components/Skeleton";
import BackLink from "@/components/ui/BackLink";
import Card from "@/components/ui/Card";
import ExternalLink from "@/components/ui/ExternalLink";
import AdminVerifiedPanel from "@/components/admin/AdminVerifiedPanel"; // MEH-3524
import AdminAlcoholPanel from "@/components/admin/AdminAlcoholPanel"; // MEH-3524
import AdminOrdersOnBehalfPanel from "@/components/admin/AdminOrdersOnBehalfPanel"; // MEH-4022
import AdminKashrutPanel from "@/components/admin/AdminKashrutPanel"; // MEH-3081
import AdminBusinessEventsPanel from "@/components/admin/AdminBusinessEventsPanel"; // MEH-3873
import AdminBusinessExperiencesPanel from "@/components/admin/AdminBusinessExperiencesPanel"; // MEH-3876
import AdminBusinessPostsPanel from "@/components/admin/AdminBusinessPostsPanel"; // MEH-4569
import AdminBusinessFaqsPanel from "@/components/admin/AdminBusinessFaqsPanel"; // MEH-3506
import useDraftImport from "@/components/admin/useDraftImport"; // MEH-4141
import AdminIdentityMatchesPanel from "@/components/admin/AdminIdentityMatchesPanel"; // MEH-3885
import PageTitle from "@/components/ui/PageTitle";
import PillTabs, { pillPanelId, pillTabId } from "@/components/ui/PillTabs";
import { useUrlSearch } from "@/lib/use-client-store";

/**
 * `producer`: the business as it is now. `formSeed`: the read the details form
 * was filled from; a newer read of the business never replaces what is typed
 * there (MEH-4467). `catalog`: its products, with what the admin added or
 * deleted on this page.
 * @type {{ key: string|null, producer: any, formSeed: any, catalog: any[], loadError: boolean }}
 */
const NO_READ = { key: null, producer: null, formSeed: null, catalog: [], loadError: false };

/** MEH-3926: hidden products are not in `products` (the public catalogue). @param {any} producer */
const catalogOf = (producer) => [...(producer?.products || []), ...(producer?.hidden_products || [])];

const TABS = ["details", "products", "delivery", "events", "owner", "badges", "orders", "tools"];
const TAB_PREFIX = "admin-edit";

/** @param {{ value: string, tab: string, children: import("react").ReactNode }} props */
function EditTabPanel({ value, tab, children }) {
  return (
    <div
      role="tabpanel"
      id={pillPanelId(TAB_PREFIX, value)}
      aria-labelledby={pillTabId(TAB_PREFIX, value)}
      hidden={tab !== value}
      className="max-w-4xl"
    >
      {children}
    </div>
  );
}

export default function EditProducerPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const { id } = useParams();
  const [reloadKey, setReloadKey] = useState(0);
  // One read per (business, reload). The answer is stored with the key it
  // answered, so «still loading» is simply «no answer for this key yet»: no
  // flag is reset inside the effect (react-hooks/set-state-in-effect).
  // MEH-2096: a catch that nulled the producer fell through to the "not found"
  // branch, so a failed request told the admin the business does not exist.
  // A 404 and an unreachable API are different facts and now render differently.
  const isAdmin = user?.role === "admin";
  const readKey = `${id}:${reloadKey}`;
  const [read, setRead] = useState(NO_READ);
  const fetching = read.key !== readKey;
  // The last loaded producer stays during a reload (the skeleton hides it),
  // so useDraftImport keeps its extension photos instead of re-asking.
  const { producer, catalog } = read;
  const loadError = !fetching && read.loadError;
  /** The business changed on the server; what is typed in the details form stays. */
  const setProducer = (next) => setRead((r) => ({ ...r, producer: next, catalog: catalogOf(next) }));
  const [fillKey, setFillKey] = useState(0); // MEH-3483: remount the forms after a page fill
  // MEH-3472: the organizer orders the WHOLE catalog the admin is building —
  // published products (producer.products) and drafts (reported by the
  // import panel). `organizeEdits` maps product id → the organizer's own
  // saved {position, group_id}. It is laid OVER every fresh list and never
  // cleared: a later import or delete must not rebuild the organizer from
  // the page-load positions and then save that stale order (rule-5a review).
  const [drafts, setDrafts] = useState(/** @type {any[]} */ ([]));
  const [organizeEdits, setOrganizeEdits] = useState(/** @type {Record<string, {position?: number|null, group_id?: string|null}>} */ ({}));
  // Bumped after the organizer saves groups, so the import panel's
  // «קבוצה: …» lines re-read the names.
  const [groupsVersion, setGroupsVersion] = useState(0);
  const t = useTranslations("admin");
  const locale = useLocale();
  // MEH-3915: which sections with their own «שמירה» hold unsaved edits. The
  // form's «שמרו שינויים» saves only its own fields and then leaves the page,
  // which threw away a delivery fee typed into «משלוחים ואיסוף» unseen.
  const { reportDirty, unsavedSections, formUnsaved } = useUnsavedSections();
  // `?tab=` opens a section by link; a pick rewrites it on the same path.
  const fromUrl = new URLSearchParams(useUrlSearch()).get("tab") ?? "";
  const [picked, setPicked] = useState(/** @type {string|null} */ (null));
  const tab = picked ?? (TABS.includes(fromUrl) ? fromUrl : TABS[0]);
  const tabsAnchor = useRef(/** @type {HTMLDivElement|null} */ (null));
  /** @param {string} next */
  const pickTab = (next) => {
    setPicked(next);
    window.history.replaceState(null, "", `${window.location.pathname}?tab=${next}`);
    // Read far down one section: start the next one from its top.
    const anchor = tabsAnchor.current;
    if (anchor && anchor.getBoundingClientRect().top < 0) anchor.scrollIntoView();
  };

  useEffect(() => {
    if (!loading && (!user || user.role !== "admin")) router.push("/login");
  }, [user, loading, router]);

  // MEH-4467: Back to this page runs the read again (the page was kept alive).
  // Text typed in the details and not saved stays; its «what I saw» stays with it.
  const showRead = useEffectEvent((/** @type {any} */ data) =>
    setRead((prev) => ({
      key: readKey,
      producer: data,
      formSeed: prev.key === readKey && formUnsaved ? prev.formSeed : data,
      catalog: catalogOf(data),
      loadError: false,
    })));

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    api
      // MEH-2072: the ADMIN shape, not the public one. This used to call
      // `/producers/${id}` -> ProducerDetailOut, which by design carries no
      // admin-only field — so ProducerForm hydrated producer_license_number,
      // address, referral_source and license_expires_at as "" and then wrote
      // those blanks back on save. Measured: a save that changed only the name
      // wiped producer_license_number '1234567' -> '' and address -> NULL.
      .get(`/admin/producers/${id}`)
      .then((r) => {
        if (!cancelled) showRead(r.data);
      })
      .catch((err) => {
        if (cancelled) return;
        // A real 404 keeps the existing "not found" copy; anything else — network
        // down, 500, timeout — is a load failure the admin can retry.
        setRead({ ...NO_READ, key: readKey, loadError: err?.response?.status !== 404 });
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin, id, readKey]);

  const organizeProducts = useMemo(
    () =>
      // MEH-3926: set_order wants every product of the business, hidden ones too.
      // MEH-4467: with what was added or deleted here, or the server refuses the order.
      [...catalog, ...drafts].map((p) =>
        organizeEdits[p.id] ? { ...p, ...organizeEdits[p.id] } : p,
      ),
    [catalog, drafts, organizeEdits],
  );
  /** @param {any[]} next */
  const recordOrganizeEdits = (next) =>
    setOrganizeEdits((prev) => ({
      ...prev,
      ...Object.fromEntries(next.map((p) => [p.id, { position: p.position, group_id: p.group_id }])),
    }));

  /** The products panel added, changed or deleted a row. @param {(list: any[]) => any[]} update */
  const updateCatalog = (update) => setRead((r) => ({ ...r, catalog: update(r.catalog) }));

  // MEH-3456: after drafts are approved (or the page got an owner, or went
  // live, MEH-4467) the page re-reads the producer without the skeleton: the
  // panel that acted keeps its result line, and unsaved text stays in every tab.
  const refreshProducer = () => {
    api
      .get(`/admin/producers/${id}`)
      .then((r) => setProducer(r.data))
      .catch(() => { /* the panel that acted already reported its own success; lib/api.js reported a 5xx of this refresh */ });  // the panel that acted already reported its own success
  };

  // MEH-3818: the form's category list, read with the producer so the form
  // draws once, complete (ProducerForm reads the same cached key).
  const categories = useApi(user?.role === "admin" ? "/categories" : null);
  // MEH-4141: the «הוסף למהמקור» extension's details for THIS draft — only its
  // empty fields, plus its photos for the gallery; saved with «שמרו שינויים».
  const draftImport = useDraftImport({ producer, ready: !loading && user?.role === "admin", categories: categories.data, t, formKey: fillKey });
  if (loading || !user || fetching || (categories.isLoading && !categories.error)) {
    return (
      <SkeletonForm fields={6} label={t("common.loading")} className="max-w-4xl mx-auto px-4 py-12" />
    );
  }

  // With no business to name, the page still has a title and a way back
  // (MEH-4467); both used to be a bare line with neither.
  if (loadError || !producer) {
    return (
      <div className="max-w-5xl mx-auto py-8">
        <BackLink href="/admin/producers" label={t("producers.list.back")} />
        <PageTitle kind="tool" className="mt-2 mb-6">
          {loadError ? t("producers.list.title") : t("producers.edit.not_found")}
        </PageTitle>
        {loadError && (
          <AdminLoadError
            onRetry={() => setReloadKey((k) => k + 1)}
            testId="admin-producer-edit-load-error"
          />
        )}
      </div>
    );
  }

  // MEH-4286: where the admin may add / rename / delete products — a draft,
  // or a live or hidden page that no account owns yet. Same rule as the
  // server (producer_claim._admin_products_editable).
  const productsEditable =
    producer.status === "draft" ||
    (["approved", "inactive"].includes(producer.status) && producer.has_owner === false);

  // No top padding on a phone: the admin content already pads there.
  return (
    <div className="max-w-5xl mx-auto pb-8 md:pt-8">
      <div className="mb-6">
        <BackLink href="/admin/producers" label={t("producers.list.back")} />
        <PageTitle kind="tool" className="mt-2">{t("producers.edit.title", { name: producer.name })}</PageTitle>
        {/* Page freshness: when the owner last pressed «כן, הכול נכון» in the
            monthly email. Absent until she has; the stale filter on the list
            is where unconfirmed pages are found. */}
        {producer.last_confirmed_at && (
          <p className="text-sm text-muted mt-1" data-testid="admin-last-confirmed">
            {t("producers.edit.last_confirmed", { date: formatDate(producer.last_confirmed_at, locale) })}
          </p>
        )}
        <TestBusinessToggle producerId={String(id)} live={producer.status === "approved"} />
      </div>
      {/* Design review 24/12: one section at a time, each with its own save.
          Every panel stays mounted (hidden), so switching tabs keeps what was
          typed and not saved yet. The tools live in their own tab. */}
      <div ref={tabsAnchor} className="scroll-mt-[calc(var(--chrome-top,82px))]" />
      {/* Eight sections: on a phone they wrap so none is off screen, and scroll away.
          The band reaches the edges of the admin content's own padding
          (AdminLayoutClient: min(1.25rem, 6.5vw) on a phone), never past them:
          a fixed -1rem went 8px off a phone's screen with 200% text (spec 94). */}
      <div className="floating-fade-under-md [--edge-bleed:0px] md:sticky md:top-[var(--chrome-top,82px)] z-30 -mx-[min(1.25rem,6.5vw)] px-[min(1.25rem,6.5vw)] md:-mx-4 md:px-4 py-2 mb-4 bg-background">
        <PillTabs
          label={t("producers.edit.nav_label")}
          idPrefix={TAB_PREFIX}
          tabs={TABS.map((value) => ({ value, label: t(`producers.edit.nav_${value}`) }))}
          value={tab}
          onChange={pickTab}
          className="flex-wrap !rounded-lg md:flex-nowrap md:!rounded-full"
        />
      </div>
      {draftImport.notice}
      <EditTabPanel value="details" tab={tab}>
        {/* MEH-3483: the owner's «ספרו לנו על העסק», saved through the admin PUT;
            a save reloads the business and remounts the forms. */}
        <AdminAboutFieldHints producer={producer} />
        <ProducerForm
          key={`form-${fillKey}`}
          initial={read.formSeed}
          producerId={id}
          unsavedSections={unsavedSections}
          reportDirty={reportDirty}
          prefill={draftImport.prefill}
          galleryExtra={draftImport.galleryExtra}
          onPrefillApplied={draftImport.onApplied}
          logoCandidate={draftImport.logoCandidate}
        />
      </EditTabPanel>
      <EditTabPanel value="products" tab={tab}>
        {/* MEH-2326: the catalogue the owner receives with the claim link. A
            draft; once she has claimed it the server answers 409, shown verbatim.
            MEH-4286: also a live page with no owner yet (e.g. published with
            consent) — strictly `has_owner === false`, so a response that did not
            hydrate it keeps the read-only panel below. */}
        {productsEditable && (
          <DraftProductsPanel
            producerId={String(id)}
            initialProducts={catalog}
            onListChange={updateCatalog}
            // «on the site within minutes» is true of a live page only; a hidden
            // page reads the draft copy (until she gets the page).
            live={producer.status === "approved"}
          />
        )}
        {/* MEH-3456: any other page (Sandra's page is live and hers) gets the
            same photo button per product; the panel above already carries it. */}
        {!productsEditable && (
          <AdminProductImagesPanel
            producerId={String(id)}
            initialProducts={catalog}
            onListChange={updateCatalog}
          />
        )}
        {/* MEH-3472: the owner's organizer, against the admin routes (same
            service, drafts in scope). It renders nothing below 2 products —
            the same rule as on the owner's dashboard. */}
        {organizeProducts.length >= 2 && (
          <Card as="section" padding="wide" className="my-6" data-testid="admin-product-organizer">
            <ProductOrganizer
              products={organizeProducts}
              onProductsChange={recordOrganizeEdits}
              onGroupsChange={() => setGroupsVersion((v) => v + 1)}
              basePath={`/admin/producers/${id}`}
            />
          </Card>
        )}
      </EditTabPanel>
      <EditTabPanel value="delivery" tab={tab}>
        {/* MEH-3475: delivery day + minimum per city, order window, payment —
            the owner's own editors, saved through the admin PUT. */}
        <AdminDeliveryPaymentPanel
          key={`delivery-${fillKey}`}
          producerId={String(id)}
          producer={producer}
          reportDirty={reportDirty}
        />
      </EditTabPanel>
      <EditTabPanel value="events" tab={tab}>
        {/* MEH-3873: the business's events, written on its behalf with consent. */}
        {/* MEH-4181: an ownerless draft's event needs no consent box — the
            business approves it with the page, at «פרסום העמוד». Same strict
            `=== false` as the draft panels above. */}
        <AdminBusinessEventsPanel
          producerId={String(id)}
          consentAtPublish={producer.status === "draft" && producer.has_owner === false}
        />
        {/* MEH-3876: its experiences, same shape; needs an owner account (the host). */}
        <AdminBusinessExperiencesPanel producerId={String(id)} hasOwner={producer.has_owner} />
        {/* MEH-4569: the business's live updates, with an admin delete. */}
        <AdminBusinessPostsPanel producerId={String(id)} />
        {/* MEH-3506: the questions and answers it wrote, with an admin delete. */}
        <AdminBusinessFaqsPanel producerId={String(id)} />
      </EditTabPanel>
      <EditTabPanel value="owner" tab={tab}>
        {/* MEH-4273: ONE hand-over panel, «הקישור לשיוך החשבון». It picks the
            mechanism by state: an ownerless draft mints the /c/ claim link
            (MEH-2325), an approved or hidden page gets the owner invite
            (MEH-2974; `inactive` because the owner's approval is what publishes
            a hidden page), and a page with an owner shows «יש בעלים». The two
            server mechanisms stay separate — only the admin's choice is gone.
            `onChanged` re-fetches: the invite panel's pending / connected line
            comes from this page's producer. */}
        <AccountLinkPanel
          producerId={String(id)}
          producer={producer}
          onChanged={refreshProducer}
        />
        {/* MEH-3377: the two steps for a business that says yes on WhatsApp
            without opening an account — show it the page (preview link; since MEH-4370 it can also claim), then
            publish with its written consent. Only an OWNERLESS draft: once she
            has claimed it the page is hers to submit, and the server would
            answer both with 409. `has_owner === false` and not `!has_owner`:
            the field is null when a route did not hydrate it, and null must
            hide the panels (fail closed, MEH-2495). */}
        {producer.status === "draft" && producer.has_owner === false && (
          <>
            <DraftPreviewLinkPanel producerId={id} />
            <PublishWithConsentPanel
              producerId={id}
              onPublished={() => {
                showToast.success(t("producers.consent_publish.published"));
                refreshProducer();
              }}
            />
          </>
        )}
        {/* MEH-4026: the owner's «request a review» link, minted here so the
            admin can send it to her ready-made. Approved only — the server
            answers any other status with 409. */}
        {producer.status === "approved" && <ReviewLinkPanel producerId={id} />}
        {/* MEH-3326: a «כן» on WhatsApp to a post on Mehamakor's Instagram and
            Facebook. Shown for every status: the post is queued only once the
            page is live (chunk C), but the yes often comes before that. */}
        <AdminSocialConsentToggle
          key={`social-${id}-${producer.social_consent_at ?? "none"}`}
          producerId={String(id)}
          consentAt={producer.social_consent_at ?? null}
          source={producer.social_consent_source ?? null}
        />
        {/* MEH-3377: the screenshot attached on «פרסום בהסכמה», read back so the
            record can be checked later. Admin-only data (it shows a private
            person's chat) — the public and owner shapes do not carry it. */}
        {producer.consent_screenshot_url && (
          <p className="text-sm mb-6">
            <ExternalLink
              data-testid="consent-screenshot-link"
              href={producer.consent_screenshot_url}
              newTab
              className="tap-area text-link text-primary"
            >
              {t("producers.consent_publish.screenshot_view")}
            </ExternalLink>
          </p>
        )}
      </EditTabPanel>
      <EditTabPanel value="badges" tab={tab}>
        {/* MEH-3524: the only way to give or remove «מאומת» (grant-verified /
            revoke-verified); the old checkbox in ProducerForm was removed in MEH-766. */}
        <AdminVerifiedPanel
          key={`verified-${id}-${producer.verified_at ?? "none"}`}
          producerId={String(id)}
          kind={producer.kind}
          verifiedAt={producer.verified_at}
          docType={producer.verification_doc_type}
        />
        {/* MEH-3081: attach a certificate the business sent (no owner account needed). */}
        <AdminKashrutPanel
          key={`kashrut-${id}`}
          producerId={String(id)}
          kind={producer.kind}
          badges={producer.kashrut_badges}
          verifiedAt={producer.kashrut_verified_at}
          expiresAt={producer.kashrut_expires_at}
        />
        {/* MEH-3524: the alcohol mark; renders nothing while ordering is off. */}
        <AdminAlcoholPanel key={`alcohol-${id}`} producerId={String(id)} />
      </EditTabPanel>
      <EditTabPanel value="orders" tab={tab}>
        {/* MEH-4022: site orders on the business's behalf, with the owner's consent. */}
        <AdminOrdersOnBehalfPanel key={`orders-on-behalf-${id}`} producerId={String(id)} />
      </EditTabPanel>
      <EditTabPanel value="tools" tab={tab}>
        {/* MEH-2312: catalog import from the business's existing store → drafts
            the admin approves. Any status: Sandra's page is approved and live. */}
        <div className="mb-6 space-y-6">
          {/* MEH-4415: which platform the catalog lives on, from the website link. */}
          <AdminCatalogPlatform key={`catalog-platform-${id}`} producerId={String(id)} />
          <AdminProductImport
            producerId={String(id)}
            onApproved={refreshProducer}
            onDraftsChange={setDrafts}
            groupsVersion={groupsVersion}
          />
          {/* MEH-3915: `blocked` — its save refills the details form and the
              delivery panels, which would drop their unsaved edits. */}
          <PageFillPanel profile={producer} owner={false} readUrl={`/admin/producers/${id}/page-fill/read`}
            blocked={formUnsaved || unsavedSections.length > 0}
            saveUrl={`/admin/producers/${id}`}
            onSaved={() => api.get(`/admin/producers/${id}`).then((r) => { setProducer(r.data); setRead((cur) => ({ ...cur, formSeed: r.data })); setFillKey((k) => k + 1); })} />
        </div>
        {/* MEH-3885: another page of the same business (same phone, email,
            website, Instagram or Facebook) — listed on demand, and a
            never-published one with its own owner merged into this page. */}
        <AdminIdentityMatchesPanel
          producerId={String(id)}
          status={producer.status}
          blocked={formUnsaved || unsavedSections.length > 0}
          onMerged={() => setReloadKey((k) => k + 1)}
        />
      </EditTabPanel>
    </div>
  );
}
