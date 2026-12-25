// @ts-check
"use client";

/**
 * Module:   FeedPostCanvas
 * Purpose:  MEH-3330 — the «פוסט מוכן לשיתוף» card in the owner's share kit.
 *           She picks a moment (this week · a new product · an upcoming
 *           holiday), sees the 4:5 post built from her page, and shares it
 *           through the phone's share sheet, downloads it, or copies a caption
 *           with a tracked link.
 * Touches:  GET /producers/me/products and /producers/me/products/ordering
 *           (what she marked sold out), and GET /producers/me/order-menu/preview
 *           (what still has a day this week), read only.
 * Does NOT: draw (feed-post-draw.js), pick products or build links
 *           (lib/share-post.js), or own navigator.share (lib/share-link.js,
 *           shareFile).
 * Related:  components/producer/ShareKitSection.jsx (the only mount point);
 *           components/StoryCardCanvas.jsx (the 9:16 sibling).
 * History:  MEH-3330 (creation).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { DownloadSimple, ShareNetwork } from "@phosphor-icons/react";
import api from "@/lib/api";
import { copyText } from "@/lib/clipboard";
import { INSTAGRAM_HANDLE } from "@/lib/brand-profiles";
import { getUpcomingHoliday } from "@/lib/holidays";
import { orderProducts } from "@/lib/product-display-order";
import { loadOwnerMenuPreview } from "@/lib/order-cart";
import { loadProductsOrdering } from "@/lib/orderable-products";
import { itemsLine, trackedLink, weekItems } from "@/lib/share-post";
import { shareFile } from "@/lib/share-link";
import { showToast } from "@/lib/toast";
import { notThisWeek } from "@/lib/weekly-menu-share";
import Button from "@/components/ui/Button";
import Select from "@/components/ui/Select";
import InlineMessage from "@/components/ui/InlineMessage";
import { Link } from "@/i18n/navigation";
import { drawPost } from "./feed-post-draw";
import CopyLabel from "@/components/ui/CopyLabel";
import Pressable from "@/components/ui/Pressable";

/** How far ahead a holiday offers its own moment (days). */
const HOLIDAY_AHEAD_DAYS = 21;
const COPIED_MS = 2500;

/**
 * `out`: marked sold out in «הזמנות», so no post offers it. `late`: on
 * the order menu with no day left (sizes out, notice, the days it is made), so
 * only the week post leaves it out.
 * A 404 is a site without ordering: nothing is known to be sold out, and the
 * post is offered as before. Any other failure is the card's own, with its
 * «נסו שוב», never a post that may offer what is gone.
 * @returns {Promise<{ out: Set<string>, late: Set<string> }>}
 */
async function loadSoldOut() {
  let rows;
  try {
    rows = await loadProductsOrdering();
  } catch (/** @type {any} */ err) {
    if (err?.response?.status === 404) return { out: new Set(), late: new Set() };
    throw err;
  }
  const menu = await loadOwnerMenuPreview();
  return {
    out: new Set(rows.filter((r) => !r.in_stock).map((r) => String(r.id))),
    late: new Set(menu ? notThisWeek(menu) : []),
  };
}

/**
 * The owner's products that are not marked sold out, in her own order, each
 * with `late`; null while loading. `allOut`: she has products and every one is
 * marked sold out.
 */
function useOwnerProducts() {
  const [products, setProducts] = useState(/** @type {any[]|null} */ (null));
  const [allOut, setAllOut] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    api
      .get("/producers/me/products")
      .then(async (r) => {
        const own = orderProducts(Array.isArray(r.data) ? r.data : []);
        const { out, late } = own.length > 0 ? await loadSoldOut() : { out: new Set(), late: new Set() };
        if (!live) return;
        const kept = own.filter((p) => !out.has(String(p.id)));
        setAllOut(own.length > 0 && kept.length === 0);
        setProducts(kept.map((p) => ({ ...p, late: late.has(String(p.id)) })));
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [attempt]);
  const retry = () => {
    setFailed(false);
    setAttempt((n) => n + 1);
  };
  return { products, allOut, failed, retry };
}

/**
 * The moments on offer: the week one only while something can be sold this week, the
 * holiday one only while a holiday is near.
 * @param {(k: string, v?: object) => string} t
 * @param {(k: string) => string} tHoliday
 * @param {boolean} hasStock
 */
function useMoments(t, tHoliday, hasStock) {
  return useMemo(() => {
    // eslint-disable-next-line no-restricted-syntax, clock/no-clock-in-render -- MEH-3861: the share kit draws from the profile fetched in the browser; the server never renders it
    const holiday = getUpcomingHoliday(HOLIDAY_AHEAD_DAYS);
    const name = holiday ? tHoliday(`${holiday.key}.name`) : null;
    const list = [
      ...(hasStock ? [{ id: "week", label: t("moment_week") }] : []),
      { id: "new", label: t("moment_new") },
    ];
    if (name) list.push({ id: "holiday", label: t("moment_holiday", { holiday: name }) });
    return { list, holidayName: name };
  }, [t, tHoliday, hasStock]);
}

/**
 * @param {{ moment: string, products: any[], pickedId: string, holidayName: string|null,
 *   t: (k: string, v?: object) => string }} a
 */
function contentFor({ moment, products, pickedId, holidayName, t }) {
  if (moment === "new") {
    const item = products.find((p) => String(p.id) === pickedId) || products[0];
    return {
      draw: { kind: "single", kicker: t("kicker_new"), item },
      caption: t("caption_new", { item: item.name }),
    };
  }
  if (moment === "holiday" && holidayName) {
    const items = weekItems(products);
    return {
      draw: { kind: "list", kicker: t("kicker_holiday", { holiday: holidayName }), items },
      caption: t("caption_holiday", { holiday: holidayName, items: itemsLine(items) }),
    };
  }
  const items = weekItems(products.filter((p) => !p.late));
  return {
    draw: { kind: "list", kicker: t("kicker_week"), items },
    caption: t("caption_week", { items: itemsLine(items) }),
  };
}

/** @param {HTMLCanvasElement} canvas @returns {Promise<Blob|null>} */
function canvasBlob(canvas) {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", 0.9));
}

/**
 * @param {{ producer: { slug?: string, id?: string, name?: string } }} props
 */
function usePostActions({ producer }) {
  const download = useCallback((/** @type {HTMLCanvasElement|null} */ canvas) => {
    if (!canvas) return;
    const a = document.createElement("a");
    a.download = `${producer.slug || producer.id}-post.jpg`;
    a.href = canvas.toDataURL("image/jpeg", 0.9);
    a.click();
  }, [producer.slug, producer.id]);

  const share = useCallback(async (/** @type {HTMLCanvasElement|null} */ canvas, /** @type {string} */ caption, /** @type {string} */ tag) => {
    if (!canvas) return;
    const url = trackedLink(producer.slug || "", "share");
    const blob = await canvasBlob(canvas);
    const file = blob ? new File([blob], `${producer.slug || "post"}.jpg`, { type: "image/jpeg" }) : null;
    // Sapir 22/12/2026: the link goes inside the text, before the tag line. A
    // separate `url` is put last by apps that join the two, which left the tag
    // between «בקישור:» and the link. A file share shows no link card anyway.
    const outcome = file ? await shareFile({ file, text: `${caption}\n${url}\n${tag}` }) : "unavailable";
    if (outcome === "unavailable") download(canvas);
  }, [producer.slug, download]);

  return { download, share };
}

/** @param {{ t: (k: string) => string, failed: boolean, allOut: boolean, retry: () => void }} props */
function EmptyOrError({ t, failed, allOut, retry }) {
  const tWeek = useTranslations("dashboard.producer.orders.share");
  if (failed) {
    return (
      <div data-testid="feed-post-error" className="mt-3">
        <InlineMessage className="mb-2">{t("load_error")}</InlineMessage>
        <Button variant="outlined" size="sm" onClick={retry}>{t("retry")}</Button>
      </div>
    );
  }
  if (allOut) {
    // The same line «מה יש השבוע» in «הזמנות» shows for the same state.
    return <p data-testid="feed-post-all-out" className="mt-3 text-sm text-fg-muted">{tWeek("empty")}</p>;
  }
  return (
    <p data-testid="feed-post-empty" className="mt-3 text-sm text-fg-muted">
      {t("empty")}{" "}
      <Link href="/producer/dashboard/edit#products" className="text-primary font-semibold underline">
        {t("empty_cta")}
      </Link>
    </p>
  );
}

/** @param {{ moments: {id: string, label: string}[], value: string, onChange: (id: string) => void, label: string }} props */
function MomentChips({ moments, value, onChange, label }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2 mt-3" data-testid="feed-post-moments">
      {moments.map((m) => (
        <Pressable
          key={m.id}
          type="button"
          aria-pressed={value === m.id}
          data-testid={`feed-post-moment-${m.id}`}
          onClick={() => onChange(m.id)}
          className={`min-h-touch px-4 rounded-full text-sm border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
            value === m.id ? "bg-primary border-primary text-white" : "border-border text-text hover:border-primary"
          }`}
        >
          {m.label}
        </Pressable>
      ))}
    </div>
  );
}

/**
 * @param {{ producer: { slug?: string, id?: string, name?: string, city?: string|null,
 *   images?: string[], categories?: { name: string }[] } }} props
 */
export default function FeedPostCanvas({ producer }) {
  const t = useTranslations("story.canvas.owner.post");
  const tOwner = useTranslations("story.canvas.owner");
  // Sapir 22/12/2026: the caption tags Mehamakor's Instagram.
  const tag = tOwner("tag_line", { handle: INSTAGRAM_HANDLE });
  const tHoliday = useTranslations("holidays");
  const tError = useTranslations("error");
  const { products, allOut, failed, retry } = useOwnerProducts();
  const { list: moments, holidayName } = useMoments(t, tHoliday, (products ?? []).some((p) => !p.late));
  const [picked, setMoment] = useState("week");
  const moment = moments.some((m) => m.id === picked) ? picked : moments[0].id;
  const [pickedId, setPickedId] = useState("");
  const [rendered, setRendered] = useState(false);
  const [copied, setCopied] = useState(false);
  const canvasRef = useRef(/** @type {HTMLCanvasElement|null} */ (null));
  const { download, share } = usePostActions({ producer });

  const content = useMemo(
    () => (products && products.length ? contentFor({ moment, products, pickedId, holidayName, t }) : null),
    [moment, products, pickedId, holidayName, t],
  );

  useEffect(() => {
    if (!content || !canvasRef.current) return undefined;
    let live = true;
    setRendered(false);
    drawPost(canvasRef.current, producer, /** @type {any} */ (content.draw), { footer: t("footer"), isCurrent: () => live })
      .then((ok) => live && setRendered(ok === true))
      .catch(() => live && setRendered(false));
    return () => {
      live = false;
    };
  }, [content, producer, t]);

  const link = trackedLink(producer.slug || "", "copy");
  const copy = () =>
    copyText(`${content?.caption || ""}\n${link}\n${tag}`).then((ok) => {
      if (!ok) return showToast.error(tError("generic"));
      setCopied(true);
      setTimeout(() => setCopied(false), COPIED_MS);
    });

  return (
    <div data-testid="feed-post" className="mt-4 pb-5 border-b border-border">
      <h3 className="font-bold text-text">{t("title")}</h3>
      <p className="text-sm text-fg-muted">{t("subtitle")}</p>
      {products === null && !failed ? (
        <p className="mt-3 text-sm text-fg-muted">{t("generating")}...</p>
      ) : !content ? (
        <EmptyOrError t={t} failed={failed} allOut={allOut} retry={retry} />
      ) : (
        <>
          <MomentChips moments={moments} value={moment} onChange={setMoment} label={t("moments_label")} />
          {moment === "new" && products.length > 1 && (
            <div className="mt-3 max-w-xs">
              <Select
                id="feed-post-product"
                label={t("pick_product")}
                value={pickedId || String(products[0].id)}
                onChange={(e) => setPickedId(e.target.value)}
                data-testid="feed-post-product"
              >
                {products.map((p) => (
                  <option key={p.id} value={String(p.id)}>{p.name}</option>
                ))}
              </Select>
            </div>
          )}
          <div className="relative mt-3 rounded-md overflow-hidden border border-border bg-background" style={{ maxWidth: 300 }}>
            <canvas
              ref={canvasRef}
              role="img"
              aria-label={t("image_alt")}
              data-testid="feed-post-canvas"
              style={{ width: "100%", height: "auto", aspectRatio: "4/5", display: "block" }}
            />
            {!rendered && (
              <div className="absolute inset-0 flex items-center justify-center text-xs text-fg-muted">
                {t("generating")}...
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2 mt-3">
            <Button variant="primary" size="sm" disabled={!rendered} leadingIcon={<ShareNetwork size={16} aria-hidden="true" />} onClick={() => share(canvasRef.current, content.caption, tag)} data-testid="feed-post-share">
              {t("share")}
            </Button>
            <Button variant="outlined" size="sm" disabled={!rendered} leadingIcon={<DownloadSimple size={16} aria-hidden="true" />} onClick={() => download(canvasRef.current)} data-testid="feed-post-download">
              {t("download")}
            </Button>
            <Button variant="outlined" size="sm" onClick={copy} data-testid="feed-post-copy">
              <CopyLabel copied={copied} label={t("copy")} copiedLabel={t("copied")} />
            </Button>
          </div>
          <pre dir="rtl" data-testid="feed-post-caption" className="mt-3 text-xs bg-green-50 rounded-sm p-3 whitespace-pre-wrap [overflow-wrap:anywhere] text-text font-body-md text-start">
            {`${content.caption}\n${link}\n${tag}`}
          </pre>
        </>
      )}
    </div>
  );
}
