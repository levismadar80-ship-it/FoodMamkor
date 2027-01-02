/**
 * Every window of the site (a dialog, a sheet, a question before an action):
 * where it is, how a person opens it, and what proves that it is the one.
 *
 * Purpose:  The one list that gallery/every-window.pictures.ts walks each
 *           night. WindowListCoverage.test.js fails when a source file opens a
 *           window that is not here.
 * Does NOT: hold the check; e2e/flows/_window-check.ts does.
 * Add one:  a line for each place in the code that draws a window. When one
 *           place draws several (decline, propose, cancel), the first line stands
 *           for the place and the others say `same: true`. No example of it on
 *           the example site? Add one to the seed; a missing example is not a reason.
 * Related:  form-list.ts (the steps are written the same way) · flows/_open-steps.ts
 * History:  MEH-4467 (Sapir 30/12/2026: every window is opened every night).
 */
import { FORMS, type FormEntry } from "./form-list";
import { SUMMARY_ROWS } from "./summary-rows";

export type WindowEntry = Pick<FormEntry, "file" | "which" | "role" | "as" | "at" | "chrome"> & {
  /** What is pressed to open it, in order, as in form-list.ts. */
  open: string[];
  /** What proves that this window opened: its `#test-id`, or words in it. */
  is: string;
  /** Another state of the window in the line above, drawn by the same place in the code. */
  same?: true;
  /** The one screen it exists on. */
  only?: "phone" | "computer";
  /** The button that closes it, when it is not called «סגירה», «ביטול» or «חזרה». */
  shut?: string;
  /** Why it stays open until the person answers. */
  held?: string;
  /** What the server answers to every save, for a window that only its answer opens (the check sends nothing). */
  saves?: { status: number; json: object };
  /** The server's answers to these addresses (their end), changed, for a window that the example site cannot show: charging is off, and every category is the site's own. */
  reads?: [address: RegExp, change: (answer: any) => object][];
};

const EDIT = "/producer/dashboard/edit";
const EDITOR = "components/dashboard/edit";
const ORDERS = "/producer/dashboard/orders";
const SETTINGS = `${ORDERS}?tab=settings`;
const GROUP_BUYS = "/producer/dashboard/group-buys";
/** Two dates, with people on the first (backend/scripts/example_windows.py). */
const DATES = "סדנת פוקאצ'ות בכמה מועדים (דמו)";
const ORDER_OWNER = "order-owner@example.com";

/** The search of the admin's list of businesses. */
const FIND = "חיפוש לפי שם או עיר";

/** A window whose form is in form-list.ts opens the way the form does. */
function ofForm(file: string, is: string, which?: string): WindowEntry {
  const form = FORMS.find((f) => f.file === file && f.which === which);
  if (!form?.open) throw new Error(`form-list.ts has no form in a window: ${file} ${which ?? ""}`);
  const { role, as, at } = form;
  // A search of a list is sent with Enter; here a field is only filled.
  const open = form.open.map((step) => (step.startsWith(`${FIND}=`) ? `${step}⏎` : step));
  return { file, which, role, as, at, open, is };
}

/** What a visitor or a customer opens. */
const VISITOR: WindowEntry[] = [
  { file: "components/CategoryDirectoryDialog.jsx", role: "guest", at: "/", open: ["#home-all-categories-tile"], is: "#home-category-directory" },
  { file: "components/LocationModal.jsx", role: "guest", at: "/map", open: ["בחירת עיר ואופן קבלה · בחרו עיר"], chrome: true, is: "בחירת עיר" },
  { file: "components/FilterSheet.jsx", role: "guest", at: "/producers", open: ["סינון"], chrome: true, is: "סינון" },
  { file: "components/HeaderSearchSheet.jsx", role: "guest", at: "/contact", open: ["#header-search-mobile"], chrome: true, is: "#header-search-sheet", only: "phone" },
  { file: "components/AccountSheet.jsx", role: "consumer", at: "/help", open: ["תפריט של"], chrome: true, is: "חשבון", only: "phone" },
  { file: "components/ChatWidget.jsx", role: "guest", at: "/help", open: ["#header-assistant"], chrome: true, is: "עוזרת" },
  { file: "components/ProducerCard.jsx", role: "guest", at: "/producers", open: ["#badge-overflow"], is: "#badge-overflow-popover", only: "phone" },
  { file: "components/LoginPromptModal.jsx", role: "guest", at: "/[slug]", open: ["#producer-updates-button"], is: "היכנסו" },
  { file: "components/PersonalMatchSheet.jsx", role: "guest", at: "/producers", open: ["התאמה אישית"], is: "#personal-match-sheet" },
  { file: "components/HostAddCta.jsx", role: "guest", at: "/events", open: ["#events-add-cta"], is: "#host-gate" },
  { file: "app/[locale]/map/components/VisitRouteDialog.jsx", role: "guest", at: "/map", open: ["משק הבקר של הראל", "#map-route-tile", "#map-route-pill"], is: "#map-route-dialog" },
  { file: "app/[locale]/cart/CartClearDialog.jsx", role: "guest", at: "/order-journey-demo", open: ["#order-add", "/cart", "#cart-clear"], is: "#cart-clear-dialog" },
  { file: "components/AlertPrefsWindow.jsx", role: "consumer", at: "/favorites", open: ["#favorites-bell"], is: "#favorites-alerts", only: "phone" },
  { file: "app/[locale]/favorites/FavoritesShare.jsx", role: "consumer", at: "/favorites", open: ["#favorites-share-open"], is: "#favorites-share-panel" },
  { file: "components/BadgeRow.jsx", role: "guest", at: "/[slug]", open: ["בית עסק מאומת"], is: "#badge-tooltip-verified" },
  { file: "components/KashrutBadgeStrip.jsx", role: "guest", at: "/[slug]", open: ["#kashrut-cert-trigger-badatz"], is: "#kashrut-cert-modal" },
  { file: "components/Lightbox.jsx", role: "guest", at: "/[slug]", open: ["הגדילו תמונה 1"], is: "תמונה" },
  { file: "components/VideoChip.jsx", role: "guest", at: "/farm-by-weight-demo", open: ["#video-chip"], is: "#video-dialog" },
  { file: "components/HandoverChooser.jsx", role: "guest", at: "/meshek-arugot-vatelem", open: ["#primary-contact-button"], is: "#handover-dialog" },
  { file: "components/MiniMap.jsx", role: "guest", at: "/events/[id]", open: ["הגדלת המפה למסך מלא"], is: "מפה" },
  { file: "components/WindowButton.jsx", which: "experience", role: "guest", at: "/experiences/[id]", open: ["#experience-nav"], is: "#experience-nav-window" },
  { file: "components/WindowButton.jsx", which: "event", role: "guest", at: "/events/[id]", open: ["#event-nav"], is: "#event-nav-window", same: true },
  { file: "components/public/ProductSheet.jsx", role: "guest", at: "/[slug]", open: ["#product-row"], is: "#product-sheet" },
  ofForm("components/public/OrderSheet.jsx", "#order-sheet"),
  ofForm("components/public/CustomRequestSheet.jsx", "#custom-request-sheet"),
  ofForm("components/ReportInfoModal.jsx", "עדכון פרטים"),
  ofForm("components/OwnershipRequestModal.jsx", "לניהול החנות"),
  ofForm("components/BusinessReportDialog.jsx", "דיווח"),
  ofForm("components/ReportButton.jsx", "דיווח"),
  ofForm("components/ReviewReportMenu.jsx", "דיווח"),
  { ...ofForm("components/RegistrationCta.jsx", "#registration-sheet", "event"), file: "components/RegistrationOverlays.jsx", which: undefined, only: "phone" },
  { file: "app/[locale]/order/[id]/OrderStatusClient.jsx", which: "change", role: "guest", at: "/order/[id] (pending)", open: ["#order-change"], is: "#order-change-dialog" },
  { file: "app/[locale]/order/[id]/OrderStatusClient.jsx", which: "cancel", role: "guest", at: "/order/[id]", open: ["#order-cancel"], is: "#order-cancel-dialog" },
  // Switched off on the server (MOVE_REQUESTS_LIVE): the button is there only because the answer says so here.
  { file: "app/[locale]/order/[id]/OrderAskChange.jsx", role: "guest", at: "/order/[id]", open: ["#order-ask-change"], reads: [[/\/product-orders\/status$/, (order) => ({ ...order, can_ask_change: true })]], is: "#order-ask-dialog" },
  { file: "app/[locale]/group-buys/[id]/GroupBuyDetailClient.jsx", role: "consumer", at: "/group-buys/[id]", open: ["#group-buy-member-cancel"], is: "לבטל" },
  { file: "components/group-buy/GroupBuyWaitlistPanel.jsx", role: "consumer", at: "/group-buys/[id] (waiting)", open: ["יציאה מרשימת ההמתנה"], is: "#ask-first" },
  { file: "components/auth/SignInAgain.jsx", role: "consumer", at: "/settings", open: ["profile-name=נועה", "שמירה"], saves: { status: 401, json: { detail: "ended" } }, is: "#sign-in-again", held: "what was typed is behind it, and nothing can be saved before a new sign-in" },
];

/** What a business owner opens in the dashboard. */
const OWNER: WindowEntry[] = [
  { file: "components/SupportContactSheet.jsx", role: "producer", at: "/producer/dashboard", open: ["#dashboard-help-cta"], is: "#support-contact-sheet" },
  { file: "components/owner-assistant/OwnerAssistantPanel.jsx", role: "producer", at: "/producer/dashboard", open: ["#owner-assistant-open"], chrome: true, is: "עוזרת" },
  { file: "components/producer/VanityLinkCard.jsx", role: "producer", at: "/producer/dashboard/share", open: ["#vanity-why"], is: "#vanity-why-content" },
  { file: "components/producer/TestimonialsCard.jsx", role: "producer", at: "/producer/dashboard/reviews", open: ["מחיקה"], is: "#ask-first" },
  { file: "components/producer/BillingStatements.jsx", role: "producer", at: "/producer/dashboard/billing", open: ["#billing-report-open"], reads: SUMMARY_ROWS, is: "לדווח" },
  ofForm("components/CategoryRequestModal.jsx", "קטגוריה"),
  { file: `${EDITOR}/LocationsEditor.jsx`, role: "producer", at: `${EDIT}#locations`, open: ["אפשרויות עבור: איסוף", "מחיקת המיקום"], is: "#ask-first" },
  { file: "components/ProductsSection.jsx", which: "delete", role: "producer", at: `${EDIT}#products`, open: ["אפשרויות עבור: לחם מחמצת כפרי", "מחיקה"], is: "למחוק" },
  { file: "components/ProductsSection.jsx", which: "same name", role: "producer", at: `${EDIT}#products`, open: ["הוספת מוצר", "שם המוצר=חלה קלועה לשבת", "הוספת מוצר"], is: "יש כבר מוצר" },
  { file: "components/dashboard/PriceJumpAsk.jsx", role: "producer", at: `${EDIT}#products`, open: ["עריכת חלה קלועה לשבת", "price-min=1", "שמירת השינויים"], is: "#price-jump-yes", shut: "לתקן את המחיר" },
  { file: "components/dashboard/ProductSaleField.jsx", role: "producer", as: "farm-owner@example.com", at: `${EDIT}#products`, open: ["עריכת סלסלת ביצים (דמו)", "#product-sale-end"], is: "#ask-first" },
  { file: "components/dashboard/PhotoCoachDialog.jsx", role: "producer", at: `${EDIT}#images`, open: ["file=public/icon-512.png"], is: "#photo-coach" },
  { file: "components/dashboard/options/OptionGroupEditor.jsx", role: "producer", at: `${EDIT}#products`, open: ["#option-groups-open", "#option-group-new"], is: "#option-group-editor" },
  { file: "app/[locale]/producer/dashboard/events/page.js", which: "cancel", role: "producer", at: "/producer/dashboard/events", open: ["אפשרויות עבור", "ביטול"], is: "#ask-first" },
  { file: "app/[locale]/producer/dashboard/events/page.js", which: "delete", role: "producer", at: "/producer/dashboard/events", open: ["אפשרויות עבור", "מחיקה"], is: "#ask-first" },
  { file: "app/[locale]/producer/dashboard/experiences/page.js", which: "cancel", role: "producer", at: "/producer/dashboard/experiences", open: ["אפשרויות עבור: סדנת גבינות בית", "ביטול"], is: "#ask-first" },
  { file: "app/[locale]/producer/dashboard/experiences/page.js", which: "delete", role: "producer", at: "/producer/dashboard/experiences", open: ["אפשרויות עבור: סדנת גבינות בית", "מחיקה"], is: "#ask-first" },
  { file: "components/ExperienceSessionsField.jsx", role: "producer", at: "/producer/dashboard/experiences", open: [`עריכה: ${DATES}`, "#experience-session-remove"], is: "ההסרה תבטל את ההרשמה" },
  { file: "components/ExperienceForm.jsx", role: "producer", at: "/producer/dashboard/experiences", open: [`עריכה: ${DATES}`, "תאריך אחד", "שמירה"], is: "#ask-first" },
  { file: "app/[locale]/producer/dashboard/group-buys/page.js", which: "close", role: "producer", at: GROUP_BUYS, open: ["#group-buy-action-close"], is: "#group-buy-action-dialog", shut: "חזרה" },
  { file: "app/[locale]/producer/dashboard/group-buys/page.js", which: "deliver", same: true, role: "producer", at: GROUP_BUYS, open: ["#group-buy-action-deliver"], is: "#group-buy-action-dialog" },
  { file: "app/[locale]/producer/dashboard/group-buys/page.js", which: "cancel", same: true, role: "producer", at: GROUP_BUYS, open: ["אפשרויות עבור: ארגז תפוזים", "ביטול"], is: "#group-buy-action-dialog" },
  { file: "components/group-buy/GroupBuyOutsideCounts.jsx", role: "producer", at: GROUP_BUYS, open: ["#group-buy-settings-toggle", "הצטרפו מחוץ לאתר=50⏎"], is: "#group-buy-outside-dialog" },
  { file: "components/group-buy/GroupBuyPickupList.jsx", role: "producer", at: GROUP_BUYS, open: ["#group-buy-pickups-toggle", "לא הגיע"], is: "#ask-first" },
  { file: "components/dashboard/RescueTab.jsx", role: "producer", at: "/producer/dashboard/rescue", open: ["אפשרויות עבור: 7001", "לא הגיע"], is: "#ask-first" },
  ofForm("components/dashboard/orders/OrderDialogs.jsx", "לדחות", "decline"),
  { ...ofForm("components/dashboard/orders/OrderDialogs.jsx", "הצעה", "propose"), same: true },
  { file: "components/dashboard/orders/OrderDialogs.jsx", which: "cancel", same: true, role: "producer", at: ORDERS, open: ["#order-more-toggle:last", "#order-action-cancel"], is: "לבטל" },
  { file: "components/dashboard/orders/OrderDialogs.jsx", which: "confirm a weighed one", same: true, role: "producer", at: ORDERS, open: ["#order-action-confirm"], is: "#order-confirm-dialog" },
  { file: "components/dashboard/orders/OrderDialogs.jsx", which: "handed", same: true, role: "producer", at: ORDERS, open: ["#order-action-handed"], is: "#order-handed-dialog" },
  { file: "components/dashboard/orders/OrderDialogs.jsx", which: "nobody came", same: true, role: "producer", at: ORDERS, open: ["#order-action-no_show"], is: "#order-no-show-dialog" },
  { file: "components/dashboard/orders/OrderEditDialog.jsx", role: "producer", at: ORDERS, open: ["#order-edit-open"], is: "#order-edit-dialog" },
  { file: "components/dashboard/orders/OrderLate.jsx", role: "producer", at: ORDERS, open: ["#order-late-open"], is: "#order-late-dialog" },
  { file: "components/dashboard/orders/OrderPayments.jsx", role: "producer", at: ORDERS, open: ["#order-pay-toggle", "#order-payment-delete"], is: "#ask-first" },
  { file: "components/dashboard/orders/HandoverLinkCard.jsx", which: "new link", role: "producer", at: "/producer/dashboard/orders/day (one place)", open: ["#handover-link-remake"], is: "#ask-first" },
  { file: "components/dashboard/orders/HandoverLinkCard.jsx", which: "stop", role: "producer", at: "/producer/dashboard/orders/day (one place)", open: ["#handover-link-stop"], is: "#ask-first" },
  { file: "components/dashboard/orders/OrderCalendarFeedCard.jsx", which: "new link", role: "producer", at: SETTINGS, open: ["#orders-feed", "#orders-feed-remake"], is: "#ask-first" },
  { file: "components/dashboard/orders/OrderCalendarFeedCard.jsx", which: "stop", role: "producer", at: SETTINGS, open: ["#orders-feed", "#orders-feed-stop"], is: "#ask-first" },
  { file: "components/dashboard/orders/OrderDestinationsCard.jsx", role: "producer", as: ORDER_OWNER, at: SETTINGS, open: ["#destinations", "#destinations-remove"], is: "#ask-first" },
  { file: "components/dashboard/orders/StaffLeave.jsx", role: "consumer", as: "example-staff@example.com", at: ORDERS, open: ["#staff-leave"], is: "לעזוב את הצוות" },
  { file: "components/dashboard/staff/StaffCard.jsx", role: "producer", at: "/producer/dashboard/tools", open: ["#staff-card", "#staff-remove"], is: "#ask-first" },
];

/** What the team opens in the admin. Its waiting rows come from example_admin_queue.py and example_windows.py. */
const ADMIN = "app/[locale]/admin";
/** A business with a video, a product that waits and an invitation that was sent. */
const HANDED = "/admin/producers/[id]/edit (invited)";
const PEOPLE = "/admin/users";
/** The queue shows the oldest item first (its page has the same path as its read, but for «/api»); a new business is the one that can be asked both questions. */
const WAITING_SHOP: WindowEntry["reads"] = [[/\/api\/admin\/approvals$/, (answer) => ({ ...answer, items: answer.items.filter((item: any) => item.kind === "business") })]];
const BILLING = /\/admin\/billing\/overview$/;
const NOTICES: WindowEntry["reads"] = [
  [BILLING, (answer) => ({ ...answer, notices_open: true })],
  // The list opens with the many example businesses that have no owner to write to.
  [/\/admin\/billing\/notices$/, (answer) => ({ ...answer, rows: answer.rows.filter((row: any) => !row.no_owner) })],
];
const TEAM: WindowEntry[] = [
  { file: `${ADMIN}/AdminLayoutClient.jsx`, role: "admin", at: "/admin/reports", open: ["#admin-menu-toggle"], chrome: true, is: "#admin-menu", only: "phone" },
  { file: `${ADMIN}/approvals/DecisionDialogs.jsx`, which: "reject", role: "admin", at: "/admin/approvals", open: ["#approval-reject"], reads: WAITING_SHOP, is: "#approval-reason-dialog" },
  { file: `${ADMIN}/approvals/DecisionDialogs.jsx`, which: "note", role: "admin", at: "/admin/approvals", open: ["#approval-note"], reads: WAITING_SHOP, is: "#approval-note-dialog" },
  { file: `${ADMIN}/content/page.js`, role: "admin", at: "/admin/content", open: ["עריכה: \"", "מחיקה"], reads: [[/\/admin\/categories$/, (rows) => rows.map((row: object) => ({ ...row, is_system: false }))]], is: "מחיקת" },
  { file: `${ADMIN}/emails/page.jsx`, role: "admin", at: "/admin/emails", open: ["#email-resend"], is: "לשלוח" },
  { file: `${ADMIN}/group-buys/page.js`, role: "admin", at: "/admin/group-buys", open: ["#gb-move-cancelled"], is: "#ask-first" },
  { file: `${ADMIN}/kashrut/page.js`, which: "approve", role: "admin", at: "/admin/kashrut", open: ["אשרי"], is: "תוקף התעודה" },
  ofForm(`${ADMIN}/kashrut/page.js`, "דחיית בקשה"),
  { file: `${ADMIN}/kashrut/page.js`, which: "revoke", role: "admin", at: "/admin/kashrut", open: ["kashrut-status:approved", "בטלי תג"], is: "ביטול התג" },
  ofForm(`${ADMIN}/name-change-requests/page.js`, "#name-change-reject-dialog"),
  ofForm(`${ADMIN}/outreach/page.jsx`, "ליד חדש"),
  { file: `${ADMIN}/outreach/page.jsx`, which: "what to say", role: "admin", at: "/admin/outreach", open: ["תסריט"], is: "תסריט" },
  { file: `${ADMIN}/outreach/page.jsx`, which: "WhatsApp", role: "admin", at: "/admin/outreach", open: ["וואטסאפ"], is: "וואטסאפ" },
  { file: `${ADMIN}/outreach/page.jsx`, which: "delete", role: "admin", at: "/admin/outreach", open: ["מחיקה"], is: "#ask-first" },
  { file: `${ADMIN}/producers/AdminDraftTwin.jsx`, role: "admin", at: "/admin/producers", open: ["producers-status:draft", "העברת הטיוטה לבעלים"], is: "להעביר את הטיוטה" },
  ofForm(`${ADMIN}/producers/DeleteProducerDialog.jsx`, "מאפייה למחיקה"),
  ofForm(`${ADMIN}/producers/ProducerDecisionModal.jsx`, "#decision-modal"),
  { ...ofForm(`${ADMIN}/producers/SlugConfirmDialog.jsx`, "כתובת באנגלית"), saves: { status: 422, json: { detail: { code: "slug_required", suggested: "maafiya" } } } },
  { file: `${ADMIN}/producers/page.js`, role: "admin", at: "/admin/producers", open: [`${FIND}=מאפייה לאישור (דמו)⏎`, "✓ אשר"], is: "אשרי בכל זאת", shut: "חזרה לבדיקה" },
  { file: `${ADMIN}/reports/page.js`, role: "admin", at: "/admin/reports", open: ["התעלם"], is: "להתעלם" },
  { file: `${ADMIN}/reviews/page.jsx`, role: "admin", at: "/admin/reviews", open: ["מחקי"], is: "למחוק את הביקורת" },
  { file: "components/admin/AdminReviewReply.jsx", role: "admin", at: "/admin/reviews", open: ["#review-remove-reply"], is: "להסיר את התגובה" },
  { file: `${ADMIN}/settings/page.js`, role: "admin", at: "/admin/settings", open: ["מצב שוק שישי: עקיפה ידנית פעילה", "שמירת ההגדרות"], is: "#ask-first" },
  { file: `${ADMIN}/users/page.js`, which: "promote", role: "admin", at: PEOPLE, open: ["פעולות נוספות", "העלי לאדמין"], is: "אדמין" },
  { file: `${ADMIN}/users/page.js`, which: "delete", same: true, role: "admin", at: PEOPLE, open: ["פעולות נוספות", "מחיקה"], is: "למחוק" },
  { file: "components/admin/BlockUserConfirm.jsx", role: "admin", at: PEOPLE, open: ["חסימה"], is: "לא תהיה אפשרות" },
  { ...ofForm(`${ADMIN}/experiences/page.js`, "שינויים"), file: "components/admin/AdminFeedbackModal.jsx" },
  { file: "components/admin/AdminProductImport.jsx", role: "admin", at: HANDED, open: ["כלים", "מחיקה"], is: "#ask-first" },
  { file: "components/admin/AdminVideoRemove.jsx", role: "admin", at: HANDED, open: ["#admin-video-remove-open"], is: "להסיר את הסרטון" },
  // Asks only about a page that is on the site, so not on HANDED (a draft).
  { file: "components/admin/TestBusinessToggle.jsx", role: "admin", at: "/admin/producers/[id]/edit", open: ["#admin-test-business-toggle"], is: "להסתיר את בית העסק מהאתר" },
  { file: "components/admin/OwnerInvitePanel.jsx", role: "admin", at: HANDED, open: ["בעלות ופרסום", "#owner-invite-cancel"], is: "#ask-first" },
  { file: "components/admin/BillingNoticeAction.jsx", role: "admin", at: "/admin/billing", open: ["#billing-notice-open"], reads: NOTICES, is: "#billing-notice-dialog" },
  { file: "components/admin/BillingPayments.jsx", role: "admin", at: "/admin/billing", open: ["רישום תשלום"], reads: [[BILLING, (answer) => ({ ...answer, payments_open: true })]], is: "#admin-billing-add-payment" },
  { file: "components/admin/BillingStatementsAdmin.jsx", role: "admin", at: "/admin/billing", open: ["הורדת סכום"], reads: NOTICES, is: "#admin-billing-lower" },
];

export const WINDOWS: WindowEntry[] = [...VISITOR, ...OWNER, ...TEAM];
