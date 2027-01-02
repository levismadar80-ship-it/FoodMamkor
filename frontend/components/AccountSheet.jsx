// @ts-check
"use client";

// MEH-2578: locale-aware Link — next/link dropped the /en prefix, and with
// localeDetection off an /en reader landed on the Hebrew page.
import { Link, usePathname } from "@/i18n/navigation";
import { answersOrders } from "@/lib/owner-bar";
import { isOwnerDashboardRoute } from "@/lib/bottom-nav-routes";
import JoinLink from "@/components/join/JoinLink";
import { useEffect, useRef } from "react";
import { House, User, ArrowUpLeft } from "@phosphor-icons/react";
import { ACCOUNT_MENU_ICONS } from "@/components/account-menu-icons"; // MEH-4315
import { useMyOrdersNavGate } from "@/lib/use-my-orders-nav-gate"; // MEH-3525
import { useTranslations } from "next-intl";
import LanguageToggle, { LanguageNames } from "@/components/LanguageToggle";
import ThemePicker, { ThemeIcon } from "@/components/ThemePicker";
import { itemsForSurface, labelKeyFor } from "@/lib/nav-registry";
import { loginLinkBackHere } from "@/lib/safe-redirect";
import Avatar from "@/components/ui/Avatar";
import { buttonLook } from "@/components/ui/Button";
import { InstallMenuAction } from "@/components/InstallPrompt";
import { useHydrated } from "@/lib/use-client-store";
import Pressable from "@/components/ui/Pressable";
import WindowHead from "@/components/ui/WindowHead";
import useBackCloses from "@/lib/use-back-closes";
import { keepTabInside, tabStops } from "@/lib/tab-stops";
import { currentOpener, returnFocus } from "@/lib/opener";
import { acquireScrollLock } from "@/lib/scroll-lock";
import dynamic from "next/dynamic";

// Loaded for an owner only: it brings the orders client with it.
const WaitingOrdersCount = dynamic(() => import("@/components/WaitingOrdersCount"), { ssr: false });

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
 *           MEH-4821 (follows the page's direction; sits on the flat bar; no
 *           assistant row: its button is beside the search on every page, Sapir 1/1/2027).
 *           MEH-4315 (row icons come from components/account-menu-icons.js,
 *           shared with the desktop UserMenu).
 */
/** MEH-4315: the row's icon from the one map the desktop menu reads too. */
function Icon({ id, ...props }) {
  const C = ACCOUNT_MENU_ICONS[id];
  return <C weight="regular" {...props} />;
}

/** @param {{ open: boolean, onClose: () => void, user: any, logout: () => void }} props */
export default function AccountSheet({ open, onClose, user, logout }) {
  const t = useTranslations();
  const pathname = usePathname();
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
    const opener = currentOpener();
    // MEH-4821: the page behind stays still, as under every other sheet.
    const releaseScroll = acquireScrollLock(document.body);
    const items = () => tabStops(panelRef.current);
    items()[0]?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") return onClose();
      if (e.key === "Tab") keepTabInside(e, panelRef.current);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      releaseScroll();
      document.removeEventListener("keydown", onKey);
      returnFocus(opener);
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
  // The way to the other side is a button and not a row among the rows (Sapir
  // 02/01/2027, as Airbnb's «Switch to hosting»): always first, both ways.
  const inDashboard = isOwnerDashboardRoute(pathname);
  const switchCls = buttonLook("outlined", "md") + " w-full";
  const siteRow = (
    <li className="py-3">
      <Link href="/" onClick={onClose} className={switchCls} data-testid="account-sheet-switch">
        <House size={20} aria-hidden="true" />
        {t("nav.to_site")}
      </Link>
    </li>
  );
  const dashboardRow = dashboard && !inDashboard && (
    <li className={pendingOwner ? liCls : "py-3"}>
      <Link href={dashboard.item.href} onClick={onClose} className={pendingOwner ? rowCls : switchCls} data-testid="account-sheet-switch">
        <Icon id="producerDashboard" size={20} className={pendingOwner ? iconCls : undefined} aria-hidden="true" />
        {t(labelKeyFor(dashboard.surface, user))}
        {answersOrders(user) && <WaitingOrdersCount />}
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
        data-clarity-mask="true"
        aria-modal="true"
        aria-label={t("nav.account")}
        // MEH-4821: 8px above the flat bar, by the height the bar itself
        // publishes (safe area included), as the alerts sheet does; 16px stay
        // free at the top. No `dir` here: the page's own direction holds.
        className="vv-pin enter-popover origin-bottom fixed inset-x-4 bottom-[calc(var(--bottom-nav-clearance,calc(3.5rem+env(safe-area-inset-bottom,0px)))+8px)] z-account-sheet max-h-[calc(100dvh-var(--bottom-nav-clearance,calc(3.5rem+env(safe-area-inset-bottom,0px)))-24px)] overflow-y-auto rounded-xl bg-surface-card border border-border p-[22px] shadow-xl"
      >
        {/* Head: avatar, name, state, and the X of every window. The name alone is
            the title, so the X stands on its line and the state is not read as a heading. */}
        <div className="flex items-center gap-3 pb-4 border-b border-border">
          <span className="w-10 h-10 shrink-0 rounded-full overflow-hidden inline-flex items-center justify-center bg-green-50 border border-border text-primary">
            {isIn ? (
              // MEH-3069: the shared circle; the ring around it is this sheet's own
              // (40px box with a 1px border → a 38px circle inside).
              <Avatar src={user.avatar_url} name={user.name} size={38} tone="none" />
            ) : (
              <User size={20} weight="regular" aria-hidden="true" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <WindowHead
              onClose={onClose}
              closeLabel={t("nav.menu_close")}
              closeTestId="account-sheet-close"
              title={
                <span className="block font-headline-md font-bold text-lg text-text">
                  {isIn ? user.name : t("account.sheet.guest_name")}
                </span>
              }
            />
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
          {inDashboard && siteRow}
          {!pendingOwner && dashboardRow}
          {row("staffOrders") && !inDashboard && (
            <li className="py-3">
              <Link href={row("staffOrders").item.href} onClick={onClose} className={switchCls} data-testid="account-sheet-switch">
                <Icon id="staffOrders" size={20} aria-hidden="true" />
                {t(row("staffOrders").surface.labelKey)}
                <WaitingOrdersCount staff />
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
          {row("registerProducer") && !user?.producer_id && (
            <li className={isIn ? "mt-1 border-t border-border pt-1" : liCls}>
              {/* Keep the guest affordance; for signed-in users this is an internal action. */}
              <JoinLink href={row("registerProducer").item.href} placement="account-sheet" onClick={onClose} className={rowCls}>
                {/* MEH-4306: gold-deep on the light panel (gold-on-dark was for green-900). */}
                <Icon id="registerProducer" size={20} weight="regular" className="text-gold-deep" aria-hidden="true" />
                {t(labelKeyFor(row("registerProducer").surface, user))}
                {/* MEH-868: raw "↗" dingbat → Phosphor ArrowUpLeft (the onward
                    diagonal in Hebrew; ms-auto pins it to the row end). On /en
                    the row ends on the right, so it points up-right there. */}
                {!isIn && <ArrowUpLeft size={16} weight="bold" className="ms-auto text-gold-deep ltr:-scale-x-100" aria-hidden="true" />}
              </JoinLink>
            </li>
          )}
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
