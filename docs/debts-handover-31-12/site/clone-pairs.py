#!/usr/bin/env python3
"""Fold the site-side copy-paste pairs of clone-baseline.txt into one owner each.

One-off codemod (MEH-4467). Run from the repo root: python3 scripts/codemods/clone-pairs.py
Every replacement names how many places it must hit; a different number stops the
run before anything is written, so it is safe to run again on a newer staging.
"""
import pathlib
import re
import sys

FE = pathlib.Path("frontend")
L = "app/[locale]/"
new, edits, errors = {}, {}, []


def text(p):
    if p not in edits:
        edits[p] = (FE / p).read_text(encoding="utf-8")
    return edits[p]


def sub(p, pat, rep, n=1, flags=re.S):
    out, k = re.subn(pat, rep, text(p), flags=flags)
    if n is not None and k != n:
        errors.append(f"{p}: {k} hits, expected {n}: {pat[:70]!r}")
    edits[p] = out
    return k


def add_import(p, line):
    if line in text(p):
        return
    # after the last top-level import statement
    ends = [m.end() for m in re.finditer(r'^import (?:[^;]*? from )?"[^"]+";[^\n]*\n', edits[p], re.M | re.S)]
    if not ends:
        errors.append(f"{p}: no import to stand after")
        return
    edits[p] = edits[p][: ends[-1]] + line + "\n" + edits[p][ends[-1]:]


def drop_unused(p, *names):
    """Remove an imported name that the file no longer uses."""
    for name in names:
        body = re.sub(r"^import [^;]*;[^\n]*\n", "", text(p), flags=re.M)
        body = re.sub(r"//[^\n]*|/\*.*?\*/", "", body, flags=re.S)
        if re.search(rf"\b{name}\b", body):
            continue
        s = edits[p]
        s = re.sub(rf'^import {name} from "[^"]+";[^\n]*\n', "", s, flags=re.M)
        s = re.sub(rf'^import {{ {name} }} from "[^"]+";[^\n]*\n', "", s, flags=re.M)

        def cut(m):
            names_in = [x.strip() for x in m.group(1).split(",") if x.strip()]
            left = [x for x in names_in if x != name]
            return m.group(0) if len(left) == len(names_in) else "import { " + ", ".join(left) + " } from"

        s = re.sub(r"^import \{([^}]*)\} from", cut, s, flags=re.M)
        edits[p] = s


# 1. Page metadata: hub and article pages -------------------------------------
new["lib/page-metadata.js"] = '''// @ts-check
/**
 * Module:   page-metadata
 * Purpose:  The metadata object of a page that is written by the site (a hub,
 *           a map, an article), and the one of an entity page that has no name
 *           to show. One owner for title, link preview and Twitter card.
 * Does NOT: build a business, recipe or event card (lib/seo.js,
 *           lib/share-card-metadata.js) or decide a page's robots.
 * Related:  lib/i18n-seo.js (URLs, hreflang), lib/og-site-image.js (the image).
 * History:  MEH-4467 (creation, from nine copies).
 */
import { buildAlternates, buildEntityTitle, OG_LOCALE } from "./i18n-seo";
import { siteOgImageUrl } from "./og-site-image";
import { linkPreview } from "./share-card-metadata";

/**
 * MEH-2853: `title` is plain; the layout template `%s | <brand>` adds the brand.
 * @param {object} p
 * @param {(key: string) => string} p.t translations of the page's namespace.
 * @param {string} p.locale
 * @param {string} p.path the page's path, with no language prefix.
 * @param {"website"|"article"} [p.type]
 * @param {string} [p.keyPrefix] "meta_" where the title keys are meta_title / meta_description.
 */
export function pageMetadata({ t, locale, path, type = "website", keyPrefix = "" }) {
  return {
    title: t(`${keyPrefix}title`),
    description: t(`${keyPrefix}description`),
    ...linkPreview({ title: buildEntityTitle(t("og_title"), locale), description: t("og_description"), path, locale, type }),
    alternates: buildAlternates(path, locale),
  };
}

/**
 * An entity page whose record has no name (MEH-641): treated like a missing
 * page, so it is not indexed, but it still names its language pair so that two
 * missing pages stay linked (MEH-476).
 * @param {{ t: (key: string) => string, locale: string, alternates: object }} p
 */
export function namelessEntityMetadata({ t, locale, alternates }) {
  return {
    title: t("title_fallback"),
    description: t("description_fallback"),
    robots: { index: false, follow: false },
    openGraph: { type: "article", locale: OG_LOCALE[locale], images: [siteOgImageUrl(locale)] },
    alternates,
  };
}
'''
PAGES = {
    "(whats-on)/events/page.js": ("/events", ""),
    "(whats-on)/experiences/page.js": ("/experiences", ""),
    "group-buys/page.js": ("/group-buys", ""),
    "map/page.js": ("/map", ""),
    "about/for-businesses/page.js": ("/about/for-businesses", ', type: "article", keyPrefix: "meta_"'),
    "about/why-local/page.js": ("/about/why-local", ', type: "article", keyPrefix: "meta_"'),
}
for page, (path, extra) in PAGES.items():
    p = L + page
    m = re.search(r"export async function generateMetadata.*?\n}\n", text(p), re.S)
    if not m:
        errors.append(f"{p}: no generateMetadata")
        continue
    block = m.group(0)
    # The shape is checked before it is replaced: a page that changed is reported.
    want = [f'buildAlternates("{path}", locale)', 't("og_title")', 't("og_description")']
    whole = "...linkPreview({" in block or ("twitter: {" in block and f'urlForLocalePath("{path}", locale)' in block)
    if any(w not in block for w in want) or not whole or ('"article"' in block) != ('"article"' in extra):
        errors.append(f"{p}: metadata has another shape now")
        continue
    robots = "...(robots ? { robots } : {})," in block
    call = f'pageMetadata({{ t, locale, path: "{path}"{extra} }})'
    ret = f"  return {{ ...(robots ? {{ robots }} : {{}}), ...{call} }};\n" if robots else f"  return {call};\n"
    fresh = re.sub(r"  return \{.*?\n  \};\n", lambda _: ret, block, count=1, flags=re.S)
    edits[p] = edits[p].replace(block, fresh)
    add_import(p, 'import { pageMetadata } from "@/lib/page-metadata";')
    drop_unused(p, "brandNameFor", "buildAlternates", "buildEntityTitle", "urlForLocalePath", "OG_LOCALE", "siteOgImageUrl", "linkPreview")

# 2. Entity pages -------------------------------------------------------------
new["components/JsonLdScript.jsx"] = '''// @ts-check
import { serializeJsonLd } from "@/lib/seo";

/**
 * Module:   JsonLdScript
 * Purpose:  The one <script type="application/ld+json"> of the site: escapes
 *           the data (serializeJsonLd) and renders nothing when there is none.
 * Does NOT: build the data (lib/seo.js).
 * History:  MEH-4467 (creation, from one copy per page).
 * @param {{ data: object | null | undefined | false }} props
 */
export default function JsonLdScript({ data }) {
  if (!data) return null;
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}
'''
for e in ("events", "experiences", "group-buys"):
    p = f"{L}{e}/[id]/page.js"
    sub(p, r"return \{\n\s*// MEH-2853[^\n]*\n\s*title: t\(\"title_fallback\"\),.*?\n      alternates,\n    \};",
        "return namelessEntityMetadata({ t, locale, alternates });")
    add_import(p, 'import { namelessEntityMetadata } from "@/lib/page-metadata";')
SCRIPT = (r'<script\s+type="application/ld\+json"\s+dangerouslySetInnerHTML=\{\{ __html: '
          r'serializeJsonLd\(((?:[^()]|\([^()]*\))*)\) \}\}\s*/>')
for f in sorted(FE.glob("app/**/*.js*")) + sorted(FE.glob("components/**/*.js*")):
    p = f.relative_to(FE).as_posix()
    if not f.is_file() or p == "components/JsonLdScript.jsx" or "serializeJsonLd(" not in f.read_text(encoding="utf-8"):
        continue
    # {x && (<script … x … />)}: the component itself renders nothing without data
    k = sub(p, r"\{(\w+) && \(\s*" + SCRIPT.replace(r"((?:[^()]|\([^()]*\))*)", r"\1") + r"\s*\)\}", r"<JsonLdScript data={\1} />", None)
    k += sub(p, r"(  if \(!(\w+)\) return null;\n)  return \(\s*" + SCRIPT.replace(r"((?:[^()]|\([^()]*\))*)", r"\2") + r"\s*\);",
             r"  return <JsonLdScript data={\2} />;", None)
    k += sub(p, SCRIPT, r"<JsonLdScript data={\1} />", None)
    if k:
        add_import(p, 'import JsonLdScript from "@/components/JsonLdScript";')
        drop_unused(p, "serializeJsonLd")
for e in ("events", "experiences", "group-buys"):
    drop_unused(f"{L}{e}/[id]/page.js", "OG_LOCALE", "siteOgImageUrl")

# 3. A mail link on a computer with no mail app -------------------------------
new["lib/when-no-mail-app.js"] = '''// @ts-check
/**
 * Module:   when-no-mail-app
 * Purpose:  Run something when a mailto: link opened nothing. A computer with
 *           no mail app gives no error and no navigation, so the click looks
 *           dead (MEH-1220, MEH-1221). A mail app that opens takes the focus:
 *           if neither "blur" nor a hidden page comes within the window, there
 *           is none.
 * Touches:  window / document listeners, removed on every path.
 * Does NOT: stop the link itself, or say what happens then (the caller copies
 *           the text and shows a toast).
 * Related:  ShareSiteActions.jsx, producer/[id]/components/ContactCard.jsx.
 * History:  MEH-4467 (creation, from two copies).
 */
const MAIL_APP_WINDOW_MS = 1200;

/** @param {() => void | Promise<void>} run */
export function whenNoMailApp(run) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const removeListeners = () => {
    window.removeEventListener("blur", onMailAppOpened);
    document.removeEventListener("visibilitychange", onVisibility);
  };
  const onMailAppOpened = () => {
    clearTimeout(timer);
    removeListeners();
  };
  const onVisibility = () => {
    if (document.hidden) onMailAppOpened();
  };
  window.addEventListener("blur", onMailAppOpened);
  document.addEventListener("visibilitychange", onVisibility);
  timer = setTimeout(() => {
    removeListeners();
    run();
  }, MAIL_APP_WINDOW_MS);
}
'''
RACE = r"let timer;\n\s*const removeListeners = .*?timer = setTimeout\(async \(\) => \{\n\s*removeListeners\(\);\n(.*?)\n(\s*)\}, MAIL_FALLBACK_MS\);"
for p in (L + "producer/[id]/components/ContactCard.jsx", "components/ShareSiteActions.jsx"):
    sub(p, RACE, r"whenNoMailApp(async () => {\n\1\n\2});")
    add_import(p, 'import { whenNoMailApp } from "@/lib/when-no-mail-app";')
sub(L + "producer/[id]/components/ContactCard.jsx",
    r"// MEH-1221: silent-mailto fallback window\..*?const MAIL_FALLBACK_MS = 1200;\n",
    "// MEH-1221: the email circle is a bare mailto and shows no address (MEH-2775:\n"
    "// only the SOLE-channel row shows it), so a customer on a desktop with no mail\n"
    "// app has NO email path at all: copy the address + toast so she can paste it.\n"
    "// A double failure shows the failure toast, never a false «copied» (MEH-1223).\n")
sub("components/ShareSiteActions.jsx", r"// Silent-mailto detection window\..*?const MAIL_FALLBACK_MS = 1200;\n\n", "")

# 4. The QR markup of a business page -----------------------------------------
new["lib/use-qr-svg.js"] = '''// @ts-check
"use client";

import { useEffect, useState } from "react";
import { renderQrSvg } from "@/lib/qr";

/**
 * The SVG markup of the QR code for `url`; null until it is drawn, and when it
 * could not be: the caller keeps its download or print button off (MEH-2785).
 * In an effect, not during render: the `qrcode` package loads on first use.
 * @param {string | null | undefined} url
 * @returns {string | null}
 */
export function useQrSvg(url) {
  const [svg, setSvg] = useState(/** @type {string | null} */ (null));
  useEffect(() => {
    if (!url) return undefined;
    let alive = true;
    renderQrSvg(url)
      .then((markup) => {
        if (alive) setSvg(markup);
      })
      .catch(() => {
        if (alive) setSvg(null);
      });
    return () => {
      alive = false;
    };
  }, [url]);
  return svg;
}
'''
QR_EFFECT = r"  useEffect\(\(\) => \{\n    if \(!url\) return;\n    let alive = true;\n    renderQrSvg\(url\).*?\}, \[url\]\);\n"
card, qpage = "components/producer/BusinessQrCard.jsx", L + "producer/dashboard/qr-card/page.js"
sub(card, r"  const \[svg, setSvg\] = useState\(null\);\n\n" + QR_EFFECT, "  const svg = useQrSvg(url);\n")
sub(qpage, r"  const \[svg, setSvg\] = useState\(null\);\n", "")
sub(qpage, r"  const url = buildBusinessQrUrl\(producer\);\n\n" + QR_EFFECT,
    "  const url = buildBusinessQrUrl(producer);\n  const svg = useQrSvg(url);\n")
for p in (card, qpage):
    add_import(p, 'import { useQrSvg } from "@/lib/use-qr-svg";')
    drop_unused(p, "useEffect", "useState", "renderQrSvg")

# 5. The error line of an owner's edit card -----------------------------------
EDIT = L + "producer/dashboard/edit/"
new["components/dashboard/CardError.jsx"] = '''// @ts-check
import { Warning } from "@phosphor-icons/react";
import InlineMessage from "@/components/ui/InlineMessage";

/**
 * Module:   CardError
 * Purpose:  The one error line of an owner's edit card, above its save button:
 *           a warning sign and the message, nothing when there is none.
 * Related:  producer/dashboard/edit/cards/CardSaveButton.jsx.
 * History:  MEH-4467 (creation, from one copy per card).
 * @param {{ message?: string | null, className?: string }} props className: the space above it.
 */
export default function CardError({ message, className = "" }) {
  if (!message) return null;
  return (
    <InlineMessage size="xs" className={`${className} flex items-center gap-1.5`.trim()}>
      <Warning size={16} weight="fill" aria-hidden="true" className="shrink-0" />
      {message}
    </InlineMessage>
  );
}
'''
ERR = (r'\{(\w+) && \(\s*<InlineMessage size="xs" className="(?:(mt-\d) )?flex items-center gap-1\.5">\s*'
       r'<Warning size=\{16\} weight="fill" aria-hidden="true" className="shrink-0" />\s*\{\1\}\s*</InlineMessage>\s*\)\}')
total = 0
for f in sorted((FE / EDIT).rglob("*.jsx")):
    p = f.relative_to(FE).as_posix()
    k = sub(p, ERR, lambda m: f"<CardError message={{{m.group(1)}}}" + (f' className="{m.group(2)}"' if m.group(2) else "") + " />", None)
    if k:
        total += k
        add_import(p, 'import CardError from "@/components/dashboard/CardError";')
        drop_unused(p, "Warning", "InlineMessage")
if total < 6:
    errors.append(f"edit-card error line: {total} places, expected 6 or more")

# 6. The home page's small map and its placeholder ----------------------------
new["components/HomepageMiniMapFrame.jsx"] = '''// @ts-check
"use client";

import { ArrowRight, MapTrifold } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import SectionHeading from "@/components/ui/SectionHeading";
import { SkeletonBlock } from "@/components/Skeleton";

/**
 * Module:   HomepageMiniMapFrame
 * Purpose:  The box around the home page's small map: heading, map area, and
 *           the «open full map» row. The map and its placeholder both stand in
 *           it, so nothing moves when the map arrives (MEH-2635, MEH-2850 C).
 * Does NOT: import Leaflet: HomepageMiniMapSkeleton is server-rendered.
 * History:  MEH-4467 (creation, from the two copies).
 * @param {object} props
 * @param {import("react").ReactNode} props.children what fills the map area.
 * @param {import("react").Ref<HTMLElement>} [props.sectionRef]
 * @param {string} [props.boxClassName] extra classes on the map area.
 * @param {() => void} [props.onOpenFull] replaces the link's own navigation.
 */
export default function HomepageMiniMapFrame({ children, sectionRef, boxClassName = "", onOpenFull }) {
  const t = useTranslations("map.homepage_mini");
  return (
    <section
      ref={sectionRef}
      aria-label={t("aria")}
      className="mt-6 mb-12 md:mt-12 md:mb-16 px-4"
      data-testid="home-minimap"
    >
      <div className="max-w-[78rem] mx-auto">
        <header className="mb-3 text-center">
          <SectionHeading>{t("dot_caption")}</SectionHeading>
        </header>
        <div className={`${boxClassName} rounded-md overflow-hidden border border-border h-[320px] md:h-[420px] relative`.trim()}>
          {children}
        </div>
        <div className="mt-3 text-center">
          <Link
            href="/map"
            className="tap-area inline-flex items-center gap-1 text-primary hover:text-primary-dark text-sm font-medium"
            onNavigate={
              onOpenFull &&
              ((event) => {
                event.preventDefault();
                onOpenFull();
              })
            }
          >
            {t("open_full")}
            {/* MEH-877: forward in both directions of reading. */}
            <ArrowRight size={16} weight="bold" aria-hidden="true" className="rtl:rotate-180" />
          </Link>
        </div>
      </div>
    </section>
  );
}

/** What stands in the map area until the map is there. */
export function HomepageMapPlaceholder() {
  const t = useTranslations("map.homepage_mini");
  return (
    <SkeletonBlock as="div" tone="brand" className="w-full h-full rounded-md flex flex-col items-center justify-center gap-3">
      <MapTrifold size={48} className="text-primary/30" />
      <p className="text-fg-muted text-sm">{t("loading")}</p>
    </SkeletonBlock>
  );
}
'''
sk, mm = "components/HomepageMiniMapSkeleton.jsx", "components/HomepageMiniMap.jsx"
sub(sk, r'import \{ ArrowRight, MapTrifold \}.*?import \{ SkeletonBlock \} from "@/components/Skeleton";\n',
    'import HomepageMiniMapFrame, { HomepageMapPlaceholder } from "@/components/HomepageMiniMapFrame";\n')
sub(sk, r'  const t = useTranslations\("map\.homepage_mini"\);\n  return \(\n.*?\n  \);\n',
    "  return (\n    <HomepageMiniMapFrame sectionRef={sectionRef}>\n      <HomepageMapPlaceholder />\n    </HomepageMiniMapFrame>\n  );\n")
sub(mm, r"function PreviewSkeleton\(\) \{.*?\n\}\n\n", "")
sub(mm, r"<PreviewSkeleton />", "<HomepageMapPlaceholder />", 2)
sub(mm, r"export default function HomepageMiniMap\(\) \{\n  const t = useTranslations\(\"map\.homepage_mini\"\);\n",
    "export default function HomepageMiniMap() {\n")
sub(mm, r'    <section\n      aria-label=\{t\("aria"\)\}.*?(        \{/\* isolate:.*?\*/\}\n)        <div className="isolate [^"]*">\n(.*?)\n        </div>\n\n        <div className="mt-3 text-center">.*?    </section>\n',
    lambda m: "    // isolate: Leaflet's panes carry z-index 400 to 700. Without a stacking\n"
              "    // context of their own the pins drew over the floating «מפה» button and\n"
              "    // took its tap (71-big-text-and-landscape F).\n"
              '    <HomepageMiniMapFrame boxClassName="isolate" onOpenFull={openFullMap}>\n'
              + re.sub(r"^    ", "", m.group(2), flags=re.M) + "\n    </HomepageMiniMapFrame>\n")
add_import(mm, 'import HomepageMiniMapFrame, { HomepageMapPlaceholder } from "@/components/HomepageMiniMapFrame";')
drop_unused(mm, "ArrowRight", "Link", "SectionHeading", "SkeletonBlock")

# 7. The two admin queues that approve, send back or refuse -------------------
new["lib/use-moderation-queue.js"] = '''// @ts-check
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { alreadyDecided } from "@/lib/already-decided";
import { detailToMessage } from "@/lib/errors";
import { showToast } from "@/lib/toast";
import { useAdminList } from "@/lib/use-admin-list";

// Written out, not built from the queue's name: a search for a route finds its
// caller, and unwired-route-guard.sh sees that the site uses it.
/** @typedef {{ feedback: string, expected_status: string }} Answer */
const SEND = {
  experiences: {
    approve: (/** @type {string} */ id, /** @type {object} */ config) => api.post(`/admin/experiences/${id}/approve`, undefined, config),
    changes: (/** @type {string} */ id, /** @type {Answer} */ body) => api.post(`/admin/experiences/${id}/request-changes`, body),
    reject: (/** @type {string} */ id, /** @type {Answer} */ body) => api.post(`/admin/experiences/${id}/reject`, body),
  },
  recipes: {
    approve: (/** @type {string} */ id, /** @type {object} */ config) => api.post(`/admin/recipes/${id}/approve`, undefined, config),
    changes: (/** @type {string} */ id, /** @type {Answer} */ body) => api.post(`/admin/recipes/${id}/request-changes`, body),
    reject: (/** @type {string} */ id, /** @type {Answer} */ body) => api.post(`/admin/recipes/${id}/reject`, body),
  },
};

/**
 * Module:   use-moderation-queue
 * Purpose:  An admin queue of things a business wrote: read one status,
 *           approve, ask for changes, refuse. Every decision sends the status
 *           the admin saw, and a row somebody already decided reloads the list.
 * Touches:  POST /admin/<queue>/<id>/{approve,request-changes,reject}.
 * Does NOT: draw anything.
 * Related:  components/admin/AdminModerationQueue.jsx (the screen).
 * History:  MEH-4467 (creation; recipes was a 1:1 copy of experiences, MEH-997).
 * @param {object} p
 * @param {"experiences"|"recipes"} p.queue the paths and the `admin.*` translations.
 * @param {ReturnType<typeof useAdminList>} p.list the page's read of one status (MEH-4467: a cached read; reloaded after a write).
 * @param {"status"|"moderation_status"} p.statusField the row's status field, also the query parameter.
 * @param {import("react").ReactNode} p.approvedIcon the sign on the «approved» toast.
 */
export function useModerationQueue({ queue, list, statusField, approvedIcon }) {
  const t = useTranslations("admin");
  const { rows, reload: load } = list;
  // «נסו שוב» shows the loading rows; rows already on screen stay when a
  // later read fails, with the error above them.
  const loading = list.loading || (Boolean(list.error) && list.validating && rows.length === 0);
  const messageOf = (error, fallbackKey) => detailToMessage(error.response?.data?.detail) || t(`${queue}.${fallbackKey}`);
  const error = list.error ? messageOf(list.error, "error_loading") : "";

  const [item, setItem] = useState(/** @type {any} */ (null));
  const [action, setAction] = useState(/** @type {"changes" | "reject" | null} */ (null));
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);

  const openModal = (/** @type {any} */ row, /** @type {"changes" | "reject" | null} */ next) => {
    setItem(row);
    setAction(next);
    setFeedback("");
  };
  const closeModal = () => openModal(null, null);

  const approve = async (/** @type {any} */ row) => {
    setBusy(true);
    try {
      await SEND[queue].approve(row.id, {
        params: { expected_status: row[statusField], seen_updated_at: row.updated_at },
      });
      showToast.success(t(`${queue}.approve_toast`), { icon: approvedIcon });
      load();
    } catch (e) {
      if (alreadyDecided(e)) load();
      showToast.error(messageOf(e, "approve_error"));
    } finally {
      setBusy(false);
    }
  };

  const submitModal = async () => {
    if (!item || !action) return;
    if (!feedback.trim()) {
      showToast.error(t(`${queue}.validate_feedback`));
      return;
    }
    setBusy(true);
    try {
      await SEND[queue][action](item.id, {
        feedback: feedback.trim(),
        expected_status: item[statusField],
      });
      showToast.success(t(`${queue}.${action === "changes" ? "changes_toast" : "reject_toast"}`));
      closeModal();
      load();
    } catch (e) {
      if (alreadyDecided(e)) {
        closeModal();
        load();
      }
      showToast.error(messageOf(e, "submit_error"));
    } finally {
      setBusy(false);
    }
  };

  return {
    t, rows, loading, error, load,
    decisions: {
      busy,
      approve,
      askChanges: (/** @type {any} */ row) => openModal(row, "changes"),
      reject: (/** @type {any} */ row) => openModal(row, "reject"),
    },
    /** The row the text window is about, or null when it is closed. */
    modalItem: item,
    /** Everything AdminFeedbackModal takes from the queue. */
    modalProps: { ns: queue, t, action, feedback, onFeedback: setFeedback, busy, onClose: closeModal, onSubmit: submitModal },
  };
}
'''
new["components/admin/AdminModerationQueue.jsx"] = '''// @ts-check
"use client";

import { useLocale, useTranslations } from "next-intl";
import { SkeletonTable } from "@/components/Skeleton";
import AdminEmpty from "@/components/admin/AdminEmpty";
import AdminFeedbackModal from "@/components/admin/AdminFeedbackModal";
import AdminLoadError from "@/components/admin/AdminLoadError";
import { AdminPagedList } from "@/components/admin/AdminPaged";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Pressable from "@/components/ui/Pressable";
import { useModerationQueue } from "@/lib/use-moderation-queue";

/**
 * Module:   AdminModerationQueue
 * Purpose:  The screen of an admin queue of things a business wrote: heading,
 *           status tabs, the paged table, and the window that asks what to
 *           write to the business. The page writes its own table, so
 *           AdminTablesStackGuard.test.js can match each cell to its heading.
 * Does NOT: read or decide (lib/use-moderation-queue.js).
 * Related:  admin/experiences/page.js, admin/recipes/page.js.
 * History:  MEH-4467 (creation; the two pages were copies of each other).
 *
 * MEH-2426: DataTable scrolls sideways between md and lg (never hides), so the
 * actions stay in reach; below md every row is a card.
 * @param {object} props
 * @param {"experiences"|"recipes"} props.queue
 * @param {string} props.tab the status on screen
 * @param {(status: string) => void} props.setTab
 * @param {ReturnType<typeof import("@/lib/use-admin-list").useAdminList>} props.list the page's read of that status
 * @param {"status"|"moderation_status"} props.statusField
 * @param {import("react").ReactNode} props.approvedIcon
 * @param {string[]} props.tabs status values; labels are admin.<queue>.tabs.*.
 * @param {(row: any) => string} props.itemLine names the row in the text window.
 * @param {(rows: any[], row: object) => import("react").ReactNode} props.table the page's DataTable;
 *   `row` is what every row component gets: t, locale and decisions.
 * @param {import("react").ReactNode} props.children the page's heading.
 */
export default function AdminModerationQueue({ queue, tab, setTab, list, statusField, approvedIcon, tabs, itemLine, table, children }) {
  const locale = useLocale();
  const { t, rows, loading, error, load, decisions, modalItem, modalProps } =
    useModerationQueue({ queue, list, statusField, approvedIcon });
  return (
    <div className="space-y-6">
      {children}
      <div className="flex gap-2 overflow-x-auto">
        {tabs.map((value) => (
          <Pressable
            key={value}
            data-testid={`admin-${queue}-tab-${value}`}
            onClick={() => setTab(value)}
            className={`min-h-touch md:min-h-0 px-4 py-2 rounded-full text-sm whitespace-nowrap transition ${
              tab === value ? "bg-primary text-white" : "bg-surface border border-border text-text hover:bg-green-50"
            }`}
          >
            {t(`${queue}.tabs.${value}`)}
          </Pressable>
        ))}
      </div>

      {error && !loading && (
        <AdminLoadError testId={`admin-${queue}-load-error`} message={error} onRetry={() => load()} />
      )}

      {loading && <SkeletonTable rows={5} cols={5} label={t("common.loading_f")} />}
      {!loading && !error && rows.length === 0 && (
        <AdminEmpty testId={`admin-${queue}-empty`}>{t(`${queue}.empty`)}</AdminEmpty>
      )}
      {!loading && rows.length > 0 && (
        <AdminPagedList rows={rows} resetKey={tab}>
          {(shown) => table(shown, { t, locale, decisions })}
        </AdminPagedList>
      )}

      {modalItem && (
        <AdminFeedbackModal {...modalProps} itemLine={itemLine(modalItem)} testId={`admin-${queue}-feedback-modal`} />
      )}
    </div>
  );
}

/**
 * The buttons of one row: every decision but the one already made.
 * @param {object} props
 * @param {"experiences"|"recipes"} props.queue
 * @param {any} props.row
 * @param {string} props.status
 * @param {string} props.sentBackStatus what this queue calls «changes asked for».
 * @param {{ busy: boolean, approve: (row: any) => void, askChanges: (row: any) => void, reject: (row: any) => void }} props.decisions
 */
export function ModerationActions({ queue, row, status, sentBackStatus, decisions }) {
  const t = useTranslations("admin");
  const { busy, approve, askChanges, reject } = decisions;
  return (
    <ActionRow>
      {status !== "approved" && (
        <Button variant="primary" size="sm" onClick={() => approve(row)} busy={busy}>
          {t(`${queue}.actions.approve`)}
        </Button>
      )}
      {status !== sentBackStatus && (
        <Button variant="outlined" size="sm" onClick={() => askChanges(row)} busy={busy}>
          {t(`${queue}.actions.changes`)}
        </Button>
      )}
      {status !== "rejected" && (
        <Button variant="dangerOutlined" size="sm" onClick={() => reject(row)} busy={busy}>
          {t(`${queue}.actions.reject`)}
        </Button>
      )}
    </ActionRow>
  );
}
'''
for q, var, state, field, icon, back in (("experiences", "ex", "modalEx", "status", "Leaf", "changes_requested"),
                                         ("recipes", "recipe", "modalRecipe", "moderation_status", "Bread", "needs_revision")):
    p = f"{L}admin/{q}/page.js"
    s = text(p)
    m = re.search(r'  const t = useTranslations\("admin"\);\n  const locale = useLocale\(\);\n  const \[tab, setTab\].*?'
                  r'  return \(\n    <div className="space-y-6">\n(?P<head>.*?)\n\n      \{/\* Tabs \*/\}.*?'
                  r'columns=\{\[\n(?P<cols>.*?)\n\s*\]\}.*?itemLine=\{(?P<line>.*?)\}\n.*?    </div>\n  \);\n', s, re.S)
    if not m:
        errors.append(f"{p}: the queue screen has another shape now")
        continue
    cols = "\n".join("            " + c + "," for c in re.findall(r't\("[^"]+"\)', m["cols"]))
    row = "ExperienceRow" if q == "experiences" else "RecipeRow"
    page = ('  const t = useTranslations("admin");\n  const [tab, setTab] = useState("pending");\n'
            f'  const list = useAdminList("/admin/{q}", {{ params: {{ {field}: tab }} }});\n  return (\n    <AdminModerationQueue\n'
            f'      queue="{q}"\n      tab={{tab}}\n      setTab={{setTab}}\n      list={{list}}\n      statusField="{field}"\n      approvedIcon={{<{icon} size={{18}} />}}\n      tabs={{TAB_VALUES}}\n'
            f"      itemLine={{({var}) => {m['line'].replace(state, var)}}}\n"
            f"      table={{(rows, shared) => (\n        <DataTable\n          columns={{[\n{cols}\n          ]}}\n        >\n"
            f"          <tbody>\n            {{rows.map(({var}) => (\n              <{row} key={{{var}.id}} row={{{var}}} {{...shared}} />\n            ))}}\n          </tbody>\n"
            f"        </DataTable>\n      )}}\n    >\n{m['head']}\n    </AdminModerationQueue>\n  );\n")
    edits[p] = s[: m.start()] + page + s[m.end():]
    sub(p, rf"\(\{{ {var}, busy, t, locale, onApprove, onChanges, onReject \}}\)", f"({{ row: {var}, t, locale, decisions }})")
    status = "ex.status" if q == "experiences" else "status"
    sub(p, r"          <ActionRow>\n.*?reject\"\)\}\n\s*</Button>\n\s*\)\}\s*</ActionRow>",
        f'          <ModerationActions queue="{q}" row={{{var}}} status={{{status}}} sentBackStatus="{back}" decisions={{decisions}} />')
    add_import(p, 'import AdminModerationQueue, { ModerationActions } from "@/components/admin/AdminModerationQueue";')
    drop_unused(p, "api", "alreadyDecided", "detailToMessage", "showToast", "useLocale", "SkeletonTable",
                "AdminFeedbackModal", "AdminLoadError", "AdminPagedList", "ActionRow", "Button", "AdminEmpty")

sub(L + "admin/recipes/page.js", r" \* REUSES: app/\[locale\]/admin/experiences/page\.js — 1:1 mirror of the\n \* experiences queue, adjusted to the recipes 4-state machine\n",
    " * The screen is components/admin/AdminModerationQueue.jsx, shared with\n * admin/experiences; what is its own here is the recipes 4-state machine\n")

# The row now has one owner; the test that compared two copies checks that both use it.
t = "__tests__/HomepageMiniMapLazy.test.jsx"
sub(t, r'    // Same row markup as the loaded map.*?expect\(skelRow\?\.\[1\]\)\.toBe\(mapRow\[1\]\);\n', """    // The loaded map and the skeleton take the row from one component, once each.
    const read = (f) => fs.readFileSync(path.resolve(__dirname, "../components", f), "utf8");
    for (const f of ["HomepageMiniMap.jsx", "HomepageMiniMapSkeleton.jsx"]) {
      expect(read(f).match(/<HomepageMiniMapFrame /g), f).toHaveLength(1);
      expect(read(f), f).not.toMatch(/href="\\/map"/);
    }
""")

# The quiet placeholder of the two map files is one now; its written reason goes with it.
sub("__tests__/LoadingGuard.test.js", r'  "components/HomepageMiniMap\.jsx": ("[^"]+",\n)  "components/HomepageMiniMapSkeleton\.jsx": "[^"]+",\n',
    r'  "components/HomepageMiniMapFrame.jsx": \1')

# This test walks the page's elements without rendering them, so it opens the shared script itself.
t = "__tests__/DietLandingPage.test.jsx"
sub(t, r'(    if \(node\.props\?\.type === "application/ld\+json"\) \{)', r"    if (node.type === JsonLdScript) return findJsonLdHtml(JsonLdScript(node.props));\n\1")
add_import(t, 'import JsonLdScript from "@/components/JsonLdScript";')

# -----------------------------------------------------------------------------
for p in new:
    if (FE / p).exists():
        errors.append(f"{p} exists already")
if errors:
    print("\n".join(errors))
    sys.exit("nothing written")
n = 0
for p, body in list(new.items()) + list(edits.items()):
    f = FE / p
    if not f.exists() or f.read_text(encoding="utf-8") != body:
        f.write_text(body, encoding="utf-8")
        n += 1
print(f"{n} files written, {len(new)} of them new")
