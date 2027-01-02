// @ts-check
/**
 * Module:   browser-storage
 * Purpose:  One list of every key the site keeps in this browser
 *           (localStorage and sessionStorage), and what a deliberate sign-out
 *           does to it: a key about the person goes with her, a key about the
 *           device stays. On a shared device the next person must not find
 *           her cart, her conversation or whom she contacted (OWASP ASVS 5.0
 *           V14.3.1).
 * Touches:  removes keys from both storages, on sign-out and account deletion;
 *           takes the number off the app icon (lib/app-badge.js).
 * Does NOT: run when a session merely expires: the same person is still there
 *           (lib/auth-context.js `logout`). Does not touch the server's copy
 *           of a cart, or cookies.
 * Related:  lib/sign-out-cleanup.js (what modules keep in memory),
 *           __tests__/BrowserStorageKeys.test.js (a key in neither list fails),
 *           docs/SYSTEM_MAP.md (what each key holds).
 * History:  MEH-4467 (creation).
 *
 * A name that ends with `*` stands for every key that begins with it.
 */
import { showWaitingOnIcon } from "@/lib/app-badge";
import { notifyClientStore } from "@/lib/use-client-store";

export const GOES_ON_SIGN_OUT = [
  "token",
  "user",
  "mehamakor.left_open_by", // whose page waits behind «sign in again» (MEH-4467)
  "order_again_hint",
  "fav_strip_hint",
  "meh_my_orders_nav",
  "mehamakor:delivery-address:v1:*",
  "meh_cart_*",
  "meh_send_*", // the key of an order whose answer has not come (MEH-4467)
  "meh_order_again",
  "mehamakor.signupLink.*", // the personal link of a waitlist email: it can cancel her sign-up (MEH-4821)
  "group_buy_draft_qty_*",
  "group_buy_draft_note_*",
  "review_draft_stars_*",
  "contact_history",
  "wa_clicked_*",
  "contacted_*",
  "review_nudge_done",
  "recently_viewed",
  "mehamakor_recent_searches",
  "personal_match_v1",
  "guest_favorites", // on sign-in they moved to the account
  "mehamakor:visit-route:v1",
  "verify-banner-dismissed",
  "mehamakor.otp_sent_at",
  "mehamakor.user_otp_sent_at",
  // A business owner's
  "producer_registration_draft",
  "producer_registration_contact",
  "description_pending",
  "mehamakor:owner-assistant:*",
  "mehamakor:google-check:*",
];

export const STAYS_ON_THE_DEVICE = [
  // A choice about this device, or this browser's own position on a page
  "theme",
  "meh_card_view", // two businesses in a row or one large card, on a phone (lib/card-view.js)
  "meh_language_offer", // she closed the line that offers the page in her language (components/LanguageOffer.jsx)
  "cookieConsent",
  "mehamakor.orderRing",
  "mehamakor.orderPushOff",
  "mehamakor.order_push_back", // her id: the order notification returns when she signs in here again (lib/order-push-sign-out.js)
  "mehamakor.order_push_end", // her id: her sign-out has not reached the server yet, so the order notification still has to end (lib/order-push-sign-out.js)
  // «added» or «last»: a business owner's passkey works here. Signing in again
  // is when it is needed, so it outlives a sign-out; it names no account.
  "mehamakor.passkey_device",
  "meh_diet_no", // diet tags a business said do not fit, by product id (lib/diet-from-text.js); her answer outlives a sign-out
  "mehamakor.signed_out_at", // when the last sign-out was, so the other open tabs sign out too
  "favorite_hint_shown",
  "app_open_counted", // this opening of the installed app was already counted (MEH-4467)
  "guest_favorites_signin_hint",
  "user_city", // a settlement, chosen signed in or not (MEH-1485: a sign-out leaves it)
  "user_location",
  "mehamakor_home_near_me",
  "map_view_state",
  "home_visible_count",
  "home_scroll_y",
  "home_return_url",
  "home_return_anchor",
  "list-return:*",
  // Public facts, the same for every visitor
  "meh_events_upcoming_any",
  "meh_experiences_count",
  "meh_group_buys_any",
  "meh_rescue_offers_any",
  // How this tab reached a business page
  "meh_order_channel",
  // A link or a step on its way through a sign-in. «כניסה בחשבון אחר» signs
  // out in the middle of it, so these must outlive the sign-out.
  "mehamakor.claimToken",
  "mehamakor.ownerInviteToken",
  "mehamakor.staffInviteToken",
  "mehamakor.ownerInviteCodeSent",
  "review_invite_*",
  "post_auth_return",
  "post_login_action",
  "pending_action",
  // Read from her public site before she had an account; shown only to the
  // account that signed up with it (lib/signup-import.js), 14 days
  "mehamakor.signup_import",
  // The public check on /join/check, made with no account
  "mehamakor.presence_check",
  "mehamakor.presence_score",
  // Which tips and lists an owner closed or ticked; keyed by business
  "mehamakor.link-everywhere.*",
  "mehamakor:cover-suggest-dismissed",
  "mehamakor.orders_intro_closed",
  "mehamakor.opening_question.*", // answered or closed «מה היה קשה או לא ברור?»; by business (MEH-4467)
  "mehamakor.owner_welcome.dismissed",
  "mehamakor.passkey_offer_closed",
  "mehamakor.whats_new.seen",
  "mehamakor.guides_read", // which guides were opened, so the search offers others
  // The counts the «רגע ראשון» cards start from. Without them a moment reached
  // while she was signed out would never show; they are about no person.
  "mehamakor.first_moments.*",
];

/** @param {string} key @param {readonly string[]} names */
export function keyIsIn(key, names) {
  return names.some((name) => (name.endsWith("*") ? key.startsWith(name.slice(0, -1)) : key === name));
}

/** @param {() => Storage} open */
function forgetIn(open) {
  try {
    const storage = open();
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
    for (const key of keys) if (key && keyIsIn(key, GOES_ON_SIGN_OUT)) storage.removeItem(key);
  } catch {
    // Storage blocked: nothing was kept in it.
  }
}

/**
 * The person signed out, or deleted her account: what was hers goes.
 * `thisTabOnly`: she did it in another tab, which already emptied what the tabs
 * share, and the next person may have signed in since.
 * @param {{ thisTabOnly?: boolean }} [options]
 */
export function forgetPersonalStorage({ thisTabOnly = false } = {}) {
  if (!thisTabOnly) forgetIn(() => globalThis.localStorage);
  forgetIn(() => globalThis.sessionStorage);
  notifyClientStore();
  // The number on the app icon is her business's, and outlives the page too.
  // Shared by the whole device, so a tab that only follows a sign-out leaves it.
  if (!thisTabOnly) showWaitingOnIcon(0);
}

const LEFT_OPEN_BY = "mehamakor.left_open_by";

/** Her session ended in the middle of something and the page waits for her.
 * Kept past a reload, so the next account to sign in is known not to be hers.
 * @param {string} userId */
export function markLeftOpen(userId) {
  try {
    localStorage.setItem(LEFT_OPEN_BY, String(userId));
  } catch {
    // Storage blocked: nothing of hers was kept in it either.
  }
}

/** Is somebody's page waiting, in any tab, or left when it was closed? */
export function leftOpen() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- read to pick a code path, never drawn
    return localStorage.getItem(LEFT_OPEN_BY) !== null;
  } catch {
    // cannot read: nobody's page is known to be waiting
    return false;
  }
}

/** An account signed in, in any tab. Not the one that left a page waiting? Then
 * what was hers goes, and the new session stays.
 * @param {string} userId @returns {boolean} it is somebody else */
export function forgetWhoLeft(userId) {
  try {
    // eslint-disable-next-line no-restricted-syntax -- compared, never drawn
    const left = localStorage.getItem(LEFT_OPEN_BY);
    if (!left) return false;
    localStorage.removeItem(LEFT_OPEN_BY);
    if (left === String(userId)) return false;
    // eslint-disable-next-line no-restricted-syntax -- put back, never drawn
    const token = localStorage.getItem("token");
    forgetPersonalStorage();
    if (token) localStorage.setItem("token", token);
    return true;
  } catch {
    return false; // Storage blocked: nothing was kept in it.
  }
}

const SIGNED_OUT_AT = "mehamakor.signed_out_at";

/** Called before the token goes, so another tab can tell a sign-out from a session that expired. */
export function markSignedOut() {
  try {
    localStorage.setItem(SIGNED_OUT_AT, String(Date.now()));
  } catch {
    // Storage blocked or full: the other tabs then show «sign in again».
  }
}

/** The last sign-out in this browser, as an opaque value to compare. */
export function lastSignOut() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- compared in a listener, never drawn
    return localStorage.getItem(SIGNED_OUT_AT);
  } catch {
    // cannot read: no sign-out to compare, so the other tabs show «sign in again»
    return null;
  }
}
