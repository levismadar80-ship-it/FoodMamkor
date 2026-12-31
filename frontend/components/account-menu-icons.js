// @ts-check
/**
 * Module:   account-menu-icons
 * Purpose:  The one icon per account-menu row, shared by the phone account
 *           sheet and the desktop avatar dropdown, so the two menus show the
 *           same picture for the same row (MEH-4315).
 * Does NOT: decide which rows exist, their hrefs or labels (lib/nav-registry.js);
 *           render anything (AccountSheet.jsx, Header.jsx UserMenu); cover the
 *           language row (LanguageToggle draws its own globe).
 * Related:  frontend/lib/nav-registry.js (ids), frontend/components/AccountSheet.jsx,
 *           frontend/components/Header.jsx (UserMenu),
 *           frontend/__tests__/AccountMenuIcons.test.jsx (every row has one,
 *           and both menus draw it).
 * History:  MEH-4315 (creation, Sapir 04/12: desktop menu looks like the phone one).
 */
import {
  Basket,
  Gauge,
  Gear,
  HeartStraight,
  Lock,
  Receipt,
  SignIn,
  SignOut,
  Storefront,
} from "@phosphor-icons/react";


/** Registry id → Phosphor icon component. */
export const ACCOUNT_MENU_ICONS = Object.freeze({
  login: SignIn,
  admin: Lock,
  producerDashboard: Gauge,
  producerPublicPage: Storefront,
  staffOrders: Basket,
  favorites: HeartStraight,
  myOrders: Receipt,
  settings: Gear,
  registerProducer: Storefront,
  logout: SignOut,
});
