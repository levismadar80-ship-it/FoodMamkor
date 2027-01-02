// @ts-check
"use client";

import { usePathname } from "@/i18n/navigation";
import { answersOrders } from "@/lib/owner-bar";
import { isOwnerDashboardRoute } from "@/lib/bottom-nav-routes";
import JoinLink from "@/components/join/JoinLink";
import { House, User } from "@phosphor-icons/react";
import { ACCOUNT_MENU_ICONS } from "@/components/account-menu-icons"; // MEH-4315
import { useMyOrdersNavGate } from "@/lib/use-my-orders-nav-gate"; // MEH-3525
import { useTranslations } from "next-intl";
import LanguageToggle from "@/components/LanguageToggle";
import ThemePicker, { ThemeIcon } from "@/components/ThemePicker";
import { itemsForSurface, labelKeyFor } from "@/lib/nav-registry";
import { loginLinkBackHere } from "@/lib/safe-redirect";
import Avatar from "@/components/ui/Avatar";
import Dialog from "@/components/ui/Dialog";
import MenuRow, { MenuList, menuRowLook } from "@/components/ui/MenuRow";
import { InstallMenuAction } from "@/components/InstallPrompt";
import { useHydrated } from "@/lib/use-client-store";
import WindowHead from "@/components/ui/WindowHead";
import dynamic from "next/dynamic";
import { optionalChunk } from "@/lib/optional-chunk";

// Loaded for an owner only: it brings the orders client with it.
const WaitingOrdersCount = dynamic(optionalChunk(() => import("@/components/WaitingOrdersCount"), "WaitingOrdersCount"), { ssr: false });

/**
 * Module:   AccountSheet
 * Purpose:  MEH-789 (Phase 6 "Cream Signature" nav system) account
 *           sheet — the secondary-actions surface opened from the bottom
 *           pill's account tab (favorites / settings / language / logout + a
 *           quiet "יש לך בית עסק?" entry). The window is ui/Dialog, its rows ui/MenuRow.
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
 *           MEH-4821 (Sapir 2/1/2027: the site's one phone sheet, ui/Dialog
 *           `mobileSheet`, on the bottom edge with a handle, and one kind of
 *           row, ui/MenuRow, the way to the business included).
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
  const isIn = !!user;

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

  if (!open) return null;

  const dashboard = row("producerDashboard");
  const inDashboard = isOwnerDashboardRoute(pathname);
  /** A row whose name, address and icon come from the registry. @param {string} id */
  const registryRow = (id, props = {}) => (
    <li key={id}>
      <MenuRow icon={<Icon id={id} size={20} aria-hidden="true" />} href={row(id).item.href} onClick={onClose} {...props}>
        {t(labelKeyFor(row(id).surface, user))}
      </MenuRow>
    </li>
  );
  const dashboardRow = dashboard && !inDashboard && registryRow("producerDashboard", {
    "data-testid": "account-sheet-switch",
    count: answersOrders(user) ? <WaitingOrdersCount /> : null,
  });

  return (
    <div className="md:hidden">
      <Dialog mobileSheet onClose={onClose} label={t("nav.account")} testId="account-sheet">
        {/* Head: avatar, name, state, and the X of every window. The name alone is
            the title, so the X stands on its line and the state is not read as a heading. */}
        <div className="flex items-center gap-3 border-b border-border pb-4">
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

        <MenuList>
          {row("login") && registryRow("login", { href: loginHref })}
          {/* MEH-2070 (A-narrow): an admin on a phone had no other way into /admin. */}
          {row("admin") && registryRow("admin")}
          {/* The way to the other side is always first, both ways (Sapir 02/01/2027). */}
          {inDashboard && (
            <li>
              <MenuRow icon={<House size={20} aria-hidden="true" />} href="/" onClick={onClose} data-testid="account-sheet-switch">
                {t("nav.to_site")}
              </MenuRow>
            </li>
          )}
          {!pendingOwner && dashboardRow}
          {row("staffOrders") && !inDashboard && registryRow("staffOrders", {
            "data-testid": "account-sheet-switch",
            count: <WaitingOrdersCount staff />,
          })}
          {/* MEH-4785: a guest's favourites live in the browser, so she has the row too. */}
          {["myOrders", "favorites", "settings"].map((id) => row(id) && registryRow(id))}
          {/* Language and appearance are here for a guest only: signed in they
              are in the settings (DisplaySettingsCard). */}
          {row("language") && (
            <li><LanguageToggle variant={row("language").surface.variant} className={menuRowLook()} /></li>
          )}
          {!isIn && (
            <li><ThemePicker className="w-full" toggleClassName={menuRowLook()} icon={<ThemeIcon />} /></li>
          )}
          <InstallMenuAction className={menuRowLook()} />
          {pendingOwner && dashboardRow}
          {row("registerProducer") && !user?.producer_id && registryRow("registerProducer", { as: JoinLink, placement: "account-sheet" })}
          {row("logout") && (
            <li>
              <MenuRow icon={<Icon id="logout" size={20} aria-hidden="true" />} tone="danger" onClick={() => { logout(); onClose(); }}>
                {/* MEH-908: «התנתקות», the key the desktop UserMenu reads too. */}
                {t(row("logout").surface.labelKey)}
              </MenuRow>
            </li>
          )}
        </MenuList>
      </Dialog>
    </div>
  );
}
