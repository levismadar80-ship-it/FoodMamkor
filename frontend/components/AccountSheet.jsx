// @ts-check
"use client";

// MEH-2578: locale-aware Link — next/link dropped the /en prefix, and with
// localeDetection off an /en reader landed on the Hebrew page.
import { Link } from "@/i18n/navigation";
import JoinLink from "@/components/join/JoinLink";
import { useEffect, useRef } from "react";
import { User, ArrowUpLeft, Sparkle, X } from "@phosphor-icons/react";
import { ACCOUNT_MENU_ICONS } from "@/components/account-menu-icons"; // MEH-4315
import { useMyOrdersNavGate } from "@/lib/use-my-orders-nav-gate"; // MEH-3525
import { useTranslations } from "next-intl";
import LanguageToggle, { LanguageNames } from "@/components/LanguageToggle";
import ThemePicker, { ThemeIcon } from "@/components/ThemePicker";
import { itemsForSurface, labelKeyFor } from "@/lib/nav-registry";
import { openSiteChat } from "@/lib/business-chat";
import { loginLinkBackHere } from "@/lib/safe-redirect";
import Avatar from "@/components/ui/Avatar";
import { InstallMenuAction } from "@/components/InstallPrompt";
import { useHydrated } from "@/lib/use-client-store";
import Pressable from "@/components/ui/Pressable";
import useBackCloses from "@/lib/use-back-closes";
import { tabStops } from "@/lib/tab-stops";

/**
 * Module:   AccountSheet
 * Purpose:  MEH-789 (Phase 6 "Cream Signature" nav system) account
 *           sheet — the secondary-actions surface opened from the bottom
 *           pill's account tab (favorites / settings / language / logout + a
 *           quiet "יש לך בית עסק?" entry). Light surface-card panel (MEH-4306).
 * Touches:  next-intl (labels), LanguageToggle (locale flip, reused 1:1).
 * Does NOT: own primary navigation (that's the pill in BottomNav.jsx); render
 *           on desktop (md:hidden); persist anything; route the account tab.
 * Related:  frontend/components/BottomNav.jsx (caller + the trigger),
 *           frontend/components/HeaderAccountButton.jsx (the dashboard's and admin's, MEH-4821),
 *           frontend/components/LanguageToggle.jsx (embedded language row),
 *           frontend/components/Header.jsx (legacy drawer it supersedes —
 *           removed in the Header minimal-top PR, MEH-789 PR-B).
 * History:  MEH-789 (creation, 2026-06-10; bottom nav system port, PR-A);
 *           MEH-868 (chrome polish: "↗" dingbat → Phosphor ArrowUpLeft;
 *           static non-interactive language row; safe-area-derived sheet
 *           offset);
 *           MEH-908 (logout copy → gerund "התנתקות" via shared
 *           account.menu.logout; deduped language row — dropped redundant
 *           leading Globe + "שפה" label, LanguageToggle is the single control).
 *           MEH-1703 chunk 3 (rows are derived from lib/nav-registry — which
 *           row exists, its href and its i18n key now have ONE declaration;
 *           order, icons and markup stay here because they genuinely differ
 *           per shell. The `showBiz` prop is gone: it was a second owner of
 *           the MEH-669 gate that the registry spells as audience "consumer").
 *           MEH-4306 (Sapir 04/12: light surface-card panel instead of the
 *           green-900 one, the site's light chrome like the desktop UserMenu;
 *           z tokens raised above the phone chat launcher, which covered the
 *           last row).
 *           MEH-4821 (follows the page's direction; sits on the flat bar).
 *           MEH-4315 (row icons come from components/account-menu-icons.js,
 *           shared with the desktop UserMenu).
 */
/** MEH-4315: the row's icon from the one map the desktop menu reads too. */
function Icon({ id, ...props }) {
  const C = ACCOUNT_MENU_ICONS[id];
  return <C weight="regular" {...props} />;
}

/** @param {{ open: boolean, onClose: () => void, user: any, logout: () => void, workArea?: boolean }} props */
export default function AccountSheet({ open, onClose, user, logout, workArea = false }) {
  const t = useTranslations();
  const panelRef = useRef(null);
  const isIn = !!user;
  useBackCloses(open, onClose); // the phone's Back closes the sheet (Sapir 22/12)

  // MEH-1703 chunk 3: which rows this sheet offers, and their hrefs/i18n keys,
  // come from the registry — the shell no longer restates them. `row(id)`
  // returns the record when the current audience earns it and undefined
  // otherwise, so each <li> below reads as an existence question.
  //
  // Order is NOT derived: the sequence is the JSX order below, because the
  // sheet's order differs from the desktop dropdown's and no single
  // declaration order describes both (the chunk-0 finding — see
  // lib/nav-registry.js's SHAPE NOTE). Icons and markup stay here for the
  // same reason.
  //
  // MEH-669's producer/admin exclusion is the registry's audience "consumer"
  // (nav-registry.js:76-77), which is why `showBiz` no longer crosses the
  // prop boundary — one owner, not two.
  const byId = new Map(
    itemsForSurface("accountSheet", {
      signedIn: isIn,
      role: user?.role ?? null,
    }).map((entry) => [entry.item.id, entry]),
  );
  // MEH-3525: «ההזמנות שלי» only while on-site ordering is on.
  const ordersOn = useMyOrdersNavGate(user);
  const row = (id) => {
    const entry = byId.get(id);
    if (entry?.item.dataGate === "orders-on" && !ordersOn) return undefined;
    // MEH-3526: the order-staff row, only for order staff.
    return entry?.item.dataGate === "staff-of" && !user?.staff_of ? undefined : entry;
  };

  // MEH-3026 (F2): «כניסה» brings the guest back to the page she opened the
  // sheet on. Read when the sheet opens, not at render: the address is a
  // browser fact and the first render must match the server's bare /login.
  // MEH-4467: computed while open once hydrated, not copied in by an effect.
  const hydrated = useHydrated();
  const loginHref = open && hydrated ? loginLinkBackHere() : "/login";

  const ownerStatus = user?.producer_id && user?.producer_kind !== "organizer"
    ? user.producer_status
    : null;
  const pendingOwner = !!row("producerDashboard") && ownerStatus === "pending";


  // Modal a11y: Escape closes, Tab is trapped inside the panel, and focus
  // returns to the trigger (the account tab) on close.
  useEffect(() => {
    if (!open) return;
    const prevActive = document.activeElement;
    const items = () => tabStops(panelRef.current);
    items()[0]?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") return onClose();
      if (e.key !== "Tab") return;
      const list = items();
      if (!list.length) return;
      const first = list[0];
      const last = list[list.length - 1];
      // MEH-3271: focus that has left the panel is pulled back in.
      const outside = !panelRef.current?.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || outside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || outside)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (prevActive instanceof HTMLElement) prevActive.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  // Border lives on the <li> (last:border-b-0 works there); the interactive
  // row carries layout + ink only.
  const liCls = isIn ? undefined : "border-b border-border last:border-b-0";
  // MEH-4306: the ink is NOT in the shared base — `text-text` is emitted after
  // `text-error` / `text-fg-muted` in the compiled CSS and would win over them.
  const rowBase =
    "flex items-center gap-3 w-full min-h-[48px] px-1 text-start text-sm font-medium rounded-md hover:bg-background transition-colors duration-fast ease-quart motion-reduce:transition-none focus-ring";
  const rowCls = rowBase + " text-text";
  const iconCls = "text-primary";
  const dashboard = row("producerDashboard");
  const dashboardRow = dashboard && (
    <li className={liCls}>
      <Link href={dashboard.item.href} onClick={onClose} className={rowCls}>
        <Icon id="producerDashboard" size={20} className={iconCls} aria-hidden="true" />
        {t(labelKeyFor(dashboard.surface, user))}
      </Link>
    </li>
  );

  return (
    <div className="md:hidden">
      {/* Scrim — click to close. Sits above the pill (z-1000), below the panel. */}
      <Pressable
        type="button"
        aria-label={t("nav.menu_close")}
        onClick={onClose}
        className="fixed inset-0 z-account-scrim bg-black/40 enter-scrim"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("nav.account")}
        // MEH-4821: 8px above the flat bar, by the height the bar itself
        // publishes (safe area included), as the alerts sheet does; 16px stay
        // free at the top. No `dir` here: the page's own direction holds.
        className="vv-pin enter-popover origin-bottom fixed inset-x-4 bottom-[calc(var(--bottom-nav-clearance,calc(3.5rem+env(safe-area-inset-bottom,0px)))+8px)] z-account-sheet max-h-[calc(100dvh-var(--bottom-nav-clearance,calc(3.5rem+env(safe-area-inset-bottom,0px)))-24px)] overflow-y-auto rounded-xl bg-surface-card border border-border p-[22px] shadow-xl"
      >
        {/* MEH-3271 (Sapir 18/11): a visible close — the scrim alone is not
            discoverable. end-3 mirrors to the reading end (rtl.md MEH-2038);
            the head reserves 12 + 44 − 22 = 34px → pe-9. */}
        <Pressable
          type="button"
          onClick={onClose}
          aria-label={t("nav.menu_close")}
          data-testid="account-sheet-close"
          className="absolute top-3 end-3 w-11 h-11 rounded-full flex items-center justify-center text-fg-muted hover:bg-background transition-colors"
        >
          <X size={18} weight="regular" aria-hidden="true" />
        </Pressable>

        {/* Head — avatar · name · state */}
        <div className="flex items-center gap-3 pb-4 border-b border-border pe-9">
          <span className="w-10 h-10 rounded-full overflow-hidden inline-flex items-center justify-center bg-green-50 border border-border text-primary">
            {isIn ? (
              // MEH-3069: the shared circle; the ring around it is this sheet's own
              // (40px box with a 1px border → a 38px circle inside).
              <Avatar src={user.avatar_url} name={user.name} size={38} tone="none" />
            ) : (
              <User size={20} weight="regular" aria-hidden="true" />
            )}
          </span>
          <div>
            <p className="font-headline-md font-bold text-lg text-text m-0">
              {isIn ? user.name : t("account.sheet.guest_name")}
            </p>
            <p className="text-xs text-fg-muted mt-0.5">
              {isIn ? t("account.sheet.connected") : t("account.sheet.guest_sub")}
            </p>
          </div>
        </div>

        {/* Secondary rows */}
        <ul className="list-none m-0 pt-1">
          {row("login") && (
            <li className={liCls}>
              <Link href={loginHref} onClick={onClose} className={rowCls}>
                <Icon id="login" size={20} weight="regular" className={iconCls} aria-hidden="true" />
                {t(row("login").surface.labelKey)}
              </Link>
            </li>
          )}
          {/* MEH-2070 (A-narrow): the admin entry. It sat on the desktop
              dropdown only, so an admin on a phone had no route into /admin at
              all — manual approval is a LOCK, and a solo operator has to be
              able to clear the queue from a phone. Audience "admin" comes from
              the registry, so a consumer or producer sheet is unchanged. */}
          {row("admin") && (
            <li className={liCls}>
              <Link href={row("admin").item.href} onClick={onClose} className={rowCls}>
                <Icon id="admin" size={20} weight="regular" className={iconCls} aria-hidden="true" />
                {t(row("admin").surface.labelKey)}
              </Link>
            </li>
          )}
          {!pendingOwner && dashboardRow}
          {row("staffOrders") && (
            <li className={liCls}>
              <Link href={row("staffOrders").item.href} onClick={onClose} className={rowCls}>
                <Icon id="staffOrders" size={20} weight="regular" className={iconCls} aria-hidden="true" />
                {t(row("staffOrders").surface.labelKey)}
              </Link>
            </li>
          )}
          {row("myOrders") && (
            <li className={liCls}>
              <Link href={row("myOrders").item.href} onClick={onClose} className={rowCls}>
                <Icon id="myOrders" size={20} weight="regular" className={iconCls} aria-hidden="true" />
                {t(labelKeyFor(row("myOrders").surface, user))}
              </Link>
            </li>
          )}
          {/* MEH-4785: guests too. Their saves live in the browser. */}
          {row("favorites") && (
            <li className={liCls}>
              <Link href={row("favorites").item.href} onClick={onClose} className={rowCls}>
                <Icon id="favorites" size={20} weight="regular" className={iconCls} aria-hidden="true" />
                {t(row("favorites").surface.labelKey)}
              </Link>
            </li>
          )}
          {pendingOwner && dashboardRow}
          {row("registerProducer") && !user?.producer_id && (
            <li className={liCls}>
              {/* Keep the guest affordance; for signed-in users this is an internal action. */}
              <JoinLink href={row("registerProducer").item.href} placement="account-sheet" onClick={onClose} className={rowCls}>
                {/* MEH-4306: gold-deep on the light panel (gold-on-dark was for green-900). */}
                <Icon id="registerProducer" size={20} weight="regular" className="text-gold-deep" aria-hidden="true" />
                {t(labelKeyFor(row("registerProducer").surface, user))}
                {/* MEH-868: raw "↗" dingbat → Phosphor ArrowUpLeft (RTL-correct
                    onward diagonal; ms-auto pins it to the row end).
                    MEH-4821: on /en the row ends on the right, so the arrow
                    is mirrored there to keep pointing outward. */}
                {!isIn && <ArrowUpLeft size={16} weight="bold" className="ms-auto text-gold-deep ltr:-scale-x-100" aria-hidden="true" />}
              </JoinLink>
            </li>
          )}
          {/* MEH-4821: the assistant, with words. The sheet closes first, so
              its focus trap has let go when the chat takes the focus. The
              dashboard and the admin have no site chat to open. */}
          {!workArea && (
            <li className={liCls}>
              <Pressable type="button" aria-haspopup="dialog" data-testid="account-ask-assistant" className={rowCls}
                onClick={() => {
                  onClose();
                  requestAnimationFrame(() => openSiteChat("account_menu"));
                }}>
                <Sparkle size={20} className={iconCls} aria-hidden="true" />
                {t("chat.launcher_open_label")}
              </Pressable>
            </li>
          )}
          {row("settings") && (
            <li className={isIn ? "mt-1 border-t border-border pt-1" : liCls}>
              <Link href={row("settings").item.href} onClick={onClose} className={rowCls}>
                <Icon id="settings" size={20} weight="regular" className={iconCls} aria-hidden="true" />
                {t(row("settings").surface.labelKey)}
              </Link>
            </li>
          )}
          {/* Language row.
              MEH-908: dropped the redundant leading Globe + "שפה" label; the
              LanguageToggle already renders its own Globe (single control),
              and "עב / EN" reads as the language affordance on its own.
              MEH-1196: dropped the leftover `ms-auto` wrapper that pushed this
              row to the OPPOSITE (END) edge from its siblings.
              MEH-1279: MEH-1196 fixed the SIDE but not the GEOMETRY — the
              embedded LanguageToggle was a 36px circle chip, so its Globe sat
              ~8px inside the sibling icon line and inflated the row height. The
              row is now the toggle itself (`variant="bare"` → bare Globe 19)
              carrying rowCls — geometrically identical to the SignOut row (same
              min-h-[48px], gap-3, start line, muted tier) and a single
              full-row tap target (≥44px). "עב / EN" moves inside as the visible
              label, which is also the button's name (WCAG 2.5.3). */}
          {row("language") && (
            <li className={liCls}>
              <LanguageToggle
                variant={row("language").surface.variant}
                className={rowBase + " text-fg-muted [&>svg]:text-primary"}
              >
                {/* MEH-1542: full native language names replace the "עב / EN"
                    abbreviation — W3C / NN/g best practice (language named in its
                    own script, no flags). Text-only change; dir="ltr" keeps the
                    Hebrew-then-English visual order and order logic is untouched. */}
                <LanguageNames />
              </LanguageToggle>
            </li>
          )}
          {/* MEH-4358: appearance, light / dark / automatic. */}
          <li className={liCls}>
            <ThemePicker
              className="w-full"
              toggleClassName={rowBase + " text-fg-muted [&>svg]:text-primary"}
              icon={<ThemeIcon />}
            />
          </li>
          <InstallMenuAction className={rowBase + " text-fg-muted"} iconClass={iconCls} />
          {row("logout") && (
            <li className={liCls}>
              <Pressable
                type="button"
                onClick={() => {
                  logout();
                  onClose();
                }}
                className={rowBase + " text-error"}
              >
                <Icon id="logout" size={20} weight="regular" className="text-error" aria-hidden="true" />
                {/* MEH-908: gerund "התנתקות" (ADR-014) via the shared
                    account.menu.logout key — neutral, aligns with the
                    noun-based sheet items, and fixes desktop UserMenu in one
                    place (both surfaces read the same key). */}
                {t(row("logout").surface.labelKey)}
              </Pressable>
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}
