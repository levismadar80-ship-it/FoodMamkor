/**
 * Every form on the site: where it is, how it opens and which button sends it.
 *
 * Purpose:  The one list spec 97-every-form walks. FormListCoverage.test.js
 *           fails when a source file draws a form and is not here.
 * Does NOT: hold the check; e2e/flows/_form-check.ts does.
 * Related:  axe-routes.ts (every page) · flows/97-every-form.spec.ts ·
 *           __tests__/FormListCoverage.test.js
 * History:  MEH-4467 (creation).
 */

type FormRole = "guest" | "producer" | "consumer" | "admin";

export type FormEntry = {
  /** The source file that draws the form, from frontend/; and which one, when it draws several. */
  file: string;
  which?: string;
  role: FormRole;
  /** Another demo account of that role, when the form changes the account or the shared one has no such data. */
  as?: string;
  /** What the `as` account's profile holds before it opens the form, when an earlier check may have filled it. */
  profile?: Record<string, string | null>;
  /** The page: an address, or a route of axe-routes.ts whose address is built from a feed. */
  at: string;
  /** What is pressed to open it, in order: the button's name, or `#its-test-id`; `field=words` types and presses Enter; `its-test-id:value` picks from a list; a step with `?` before it is skipped when its button is not there. */
  open?: string[];
  /** The button that sends it. */
  send: string;
  /** A value for a field whose id, label or name holds the key, where the general one does not fit. */
  values?: Record<string, string>;
  /** Values for the second try of the test: a phone gets three codes an hour, and the first try used them. */
  onRetry?: Record<string, string>;
  /** What is chosen by pressing (a chip, a date) once the fields are filled. `#its-test-id last` is the last choice of that group: hours leave the list as the day goes by. */
  choose?: string[];
  /** The part every page shares (the footer), outside `main`. */
  chrome?: true;
  /** Why the send button may be locked while the form is empty or wrong, and where the person reads the reason. */
  locked?: string;
  /** Why it is right to save it empty: nothing in it is required. */
  optional?: string;
  /** Why it cannot be sent empty or wrong: it has a value from the start. */
  complete?: string;
  /** Why it is sent only while the server fails, and never saved. */
  unsaved?: string;
  /** Entries of one turn run one after another: they share what the example data has one of. */
  turn?: string;
  /** Why a right form sends nothing by itself. */
  noWrite?: string;
  /** Where what was sent is shown, when it is not in the form itself; the same as `at` when the page lists it. */
  seenAt?: string;
  /** What is pressed to see it again after the save, when it is not what opened it. */
  again?: string[];
  /** The form says that it was sent only when the mail left, and the run's server has no mail: what it answers where there is one, and why. */
  mailed?: { answer: Record<string, unknown>; why: string };
  /** Why it is not shown again to whoever sent it. */
  notSeen?: string;
};

/** A place where a person picks a photo or a file. */
export type UploadEntry = Pick<FormEntry, "file" | "which" | "role" | "as" | "profile" | "at" | "open"> & {
  /** The test id or the id of the file field; without it, the first one of what is open. */
  input?: string;
  /** Where the photo goes when it is not `/api/upload/…`. */
  to?: string;
  /** The button of the window that shows the photo first and asks. */
  confirm?: string;
  /** The server keeps the photo by itself, so with a pretend answer the page can only say that it is up. */
  saysSo?: boolean;
  /** Why the photo that works is not tried. */
  onlyRefusals?: string;
};

const SENT = "it goes to the team or by email; the sender does not see it again";
const CARDS = "app/[locale]/producer/dashboard/edit/cards";
const EDIT = "/producer/dashboard/edit";
const ORDERS = "/producer/dashboard/orders";
const ADMIN = "app/[locale]/admin";
const DRAFT = "/admin/producers/[id]/edit (draft)";

/** Where a visitor fills something in. */
const VISITOR: FormEntry[] = [
  { file: "app/[locale]/contact/ContactClient.jsx", role: "guest", at: "/contact", send: "שליחת הפנייה", notSeen: SENT },
  { file: "app/[locale]/login/LoginClient.jsx", role: "guest", at: "/login", send: "כניסה", values: { email: "demo-consumer@example.com", password: "DEMO_CONSUMER_PASSWORD" }, notSeen: "it opens the account" },
  { file: "app/[locale]/forgot-password/ForgotPasswordClient.jsx", role: "guest", at: "/forgot-password", send: "שלחו קישור לאיפוס", notSeen: SENT },
  { file: "app/[locale]/reset-password/ResetPasswordClient.jsx", role: "guest", at: "/reset-password", send: "שמירת הסיסמה", notSeen: "a password is never shown" },
  { file: "app/[locale]/recommend/RecommendClient.jsx", role: "guest", at: "/recommend", send: "שליחת ההמלצה", notSeen: SENT },
  { file: "components/Footer.jsx", role: "guest", at: "/help", send: "להירשם", chrome: true, notSeen: SENT },
  { file: "app/[locale]/register/RegisterClient.jsx", role: "guest", at: "/register", send: "#register-submit", notSeen: "a new account" },
  { file: "app/[locale]/owner-invite/OwnerInviteClient.jsx", role: "guest", at: "/owner-invite/[token]", send: "להמשיך עם מייל", notSeen: SENT },
  { file: "components/RegistrationCta.jsx", which: "event", role: "guest", at: "/events/[id]", open: ["הרשמה לאירוע"], send: "שליחת ההרשמה", notSeen: SENT },
  { file: "components/RegistrationCta.jsx", which: "workshop", role: "guest", at: "/experiences/[id]", open: ["הרשמה לסדנה"], send: "שליחת ההרשמה", notSeen: SENT },
  { file: "app/[locale]/group-buys/[id]/GroupBuyDetailClient.jsx", role: "consumer", at: "/group-buys/[id]", send: "אני רוצה להצטרף", again: [], values: { "כמות": "2" }, turn: "the second customer", complete: "the number of units is there from the start", as: "golden-customer@example.com", notSeen: "the note is for the business: its pickup list shows it" },
  { file: "components/ReportInfoModal.jsx", role: "guest", at: "/[slug]", open: ["טעות בפרטים? עדכנו אותנו"], send: "שליחת העדכון", notSeen: SENT },
  { file: "components/OwnershipRequestModal.jsx", role: "guest", at: "/example-no-owner", open: ["לניהול החנות"], send: "שליחת הבקשה", values: { "ownership-name": "דנה כהן" }, mailed: { answer: { sent: true }, why: "access_request.py answers sent: false when the mail did not leave" }, notSeen: SENT },
  { file: "components/BusinessReportDialog.jsx", role: "guest", at: "/[slug]", open: ["דיווח על בית עסק"], send: "שלחו דיווח", choose: ["בעיה אחרת"], notSeen: SENT },
  { file: "components/ReportButton.jsx", role: "consumer", at: "/events/[id]", open: ["דיווח על האירוע"], send: "שלחו דיווח", choose: ["בעיה אחרת"], notSeen: SENT },
  { file: "components/ReviewReportMenu.jsx", role: "guest", at: "/[slug]", open: ["אפשרויות לביקורת", "דיווח על הביקורת"], send: "שליחת הדיווח", choose: ["לא קשורה לבית העסק"], notSeen: SENT },
  { file: "components/ReviewsSection.jsx", which: "review", role: "consumer", at: "/[slug]", open: ["#reviews-star-4"], send: "פרסמו ביקורת" },
  { file: "app/[locale]/my-orders/GuestOrdersByPhone.jsx", role: "consumer", as: "demo-consumer@example.com", profile: { phone: null }, at: "/my-orders", open: ["#my-orders-guest-toggle"], send: "#my-orders-guest-phone-save", notSeen: "a code is sent", turn: "the customer's phone" },
  { file: "app/[locale]/settings/page.jsx", role: "consumer", at: "/settings", send: "שמירה", locked: "nothing changed yet", turn: "the customer's phone" },
  { file: "app/[locale]/recommend/OwnBusinessRequestClient.jsx", role: "guest", at: "/recommend?mine=1", send: "#own-request-submit", notSeen: SENT },
  { file: "app/[locale]/register/producer/steps/AccountStep.jsx", role: "guest", at: "/register/producer?way=form", send: "הבא", notSeen: "the next step opens", noWrite: "the last step sends it all" },
  // Sapir 31/12: the checker is on a business page only from seven towns; galil-farm (backend/seed_data.py) has them.
  { file: "components/DeliveryWaitlistForm.jsx", role: "guest", at: "/galil-farm", open: ["#info-delivery-toggle", "delivery-checker-city=אילת", "#delivery-waitlist-cta"], send: "#delivery-waitlist-submit", notSeen: SENT },
  { file: "components/public/CustomRequestSheet.jsx", role: "guest", at: "/order-journey-demo", open: ["#custom-request-open"], send: "#custom-request-send", notSeen: SENT, values: { "טלפון": "0500000091" }, onRetry: { "טלפון": "0500000094" }, choose: ["#order-sheet-send-code", "order-sheet-code=246810"] },
  { file: "components/public/OrderSheet.jsx", role: "guest", at: "/order-journey-demo", open: ["?#order-add", "#order-bar-open"], send: "#order-sheet-send", notSeen: SENT, values: { "טלפון": "0500000092" }, onRetry: { "טלפון": "0500000095" }, choose: ["#order-sheet-slot last", "#order-sheet-send-code", "order-sheet-code=246810"], locked: "the sheet says what is missing" },
  { file: "components/AccountDeleteCard.jsx", role: "consumer", at: "/settings", open: ["אבטחה", "מחיקת החשבון"], send: "מחיקת החשבון", values: { "danger-email": "demo-consumer@example.com" }, locked: "the field above it asks for the account's address first", unsaved: "it deletes the account" },
  { file: "components/join/PresenceOpening.jsx", role: "guest", at: "/join/check", open: ["#presence-place-site"], send: "#presence-start", choose: ["#presence-owner"], noWrite: "the questions open next, also when the site cannot be read", notSeen: "the questions open next" },
  { file: "components/group-buy/GroupBuyMemberPanel.jsx", role: "consumer", at: "/group-buys/[id]", send: "#group-buy-qty-save", turn: "the second customer", complete: "the number of units is there from the start", as: "golden-customer@example.com", values: { "כמות": "6" } },
  { file: "components/EmailChangeForm.jsx", role: "consumer", at: "/settings", open: ["שינוי כתובת מייל"], send: "שמירת הכתובת", values: { password: "DEMO_CONSUMER_PASSWORD" }, notSeen: "waits for the new address", as: "golden-customer@example.com", turn: "the second customer" },
];

/** The owner's dashboard. */
const OWNER: FormEntry[] = [
  { file: `${CARDS}/DescriptionCard.jsx`, role: "producer", at: `${EDIT}#bio`, send: "שמירה", optional: "nothing in it is required" },
  { file: `${CARDS}/OwnerStoryCard.jsx`, role: "producer", at: `${EDIT}#owner-story`, send: "שמירה", values: { "שנת הקמה": "2015" }, optional: "nothing in it is required" },
  { file: `${CARDS}/BusinessNameCard.jsx`, role: "producer", at: `${EDIT}#business-name`, send: "החלפת השם", notSeen: "with no AI key in the tests it waits for the team, and the card shows the waiting name instead of the form" },
  { file: `${CARDS}/VideoCard.jsx`, role: "producer", at: `${EDIT}#images`, send: "שמירת הסרטון", values: { "video-link": "https://www.youtube.com/watch?v=dQw4w9WgXcQ" } },
  { file: `${CARDS}/CategoriesCard.jsx`, role: "producer", at: `${EDIT}#categories`, send: "שמירת קטגוריות", choose: ["#category-chip-4"], locked: "nothing changed yet" },
  { file: `${CARDS}/ContactChannelsCard.jsx`, role: "producer", at: `${EDIT}#contact-channels`, send: "שמירת ערוצי קשר", values: { "עדכונים בוואטסאפ": "https://chat.whatsapp.com/FormCheck", "טיקטוק": "https://www.tiktok.com/@formcheck" } },
  { file: `${CARDS}/FaqCard.jsx`, role: "producer", at: `${EDIT}#questions`, send: "#faq-save" },
  { file: "components/dashboard/edit/PaymentInfoEditor.jsx", role: "producer", at: `${EDIT}#payment-info`, send: "#payment-info-save", choose: ["ביט"], locked: "nothing changed yet" },
  { file: `${CARDS}/PricingCard.jsx`, role: "producer", at: `${EDIT}#pricing`, send: "שמירה", values: { "מחיר התחלתי": "מ-₪31" }, optional: "nothing in it is required" },
  { file: `${CARDS}/LicenseCard.jsx`, role: "producer", at: `${EDIT}#license`, send: "שמירה", values: { "מספר רישיון": "10-000002" }, optional: "nothing in it is required" },
  { file: "components/dashboard/edit/cards/DeliveryCard.jsx", role: "producer", at: `${EDIT}#delivery`, send: "שמירה", optional: "nothing in it is required" },
  { file: "components/dashboard/edit/LocationsEditor.jsx", role: "producer", at: `${EDIT}#locations`, open: ["הוסיפו מיקום"], send: "#location-save", seenAt: `${EDIT}#locations` },
  { file: "app/[locale]/producer/dashboard/edit/HoursCard.jsx", role: "producer", at: `${EDIT}#hours`, send: "שמירה", choose: ["שבת"], locked: "nothing changed yet" },
  { file: "components/ProductsSection.jsx", which: "new", role: "producer", at: `${EDIT}#products`, open: ["הוספת מוצר"], send: "הוספת מוצר", again: ["עריכת בדיקה של טופס"] },
  { file: "components/ProductsSection.jsx", which: "edit", role: "producer", at: `${EDIT}#products`, open: ["עריכת חלה קלועה לשבת"], send: "שמירת השינויים", values: { "שם המוצר": "חלה קלועה לשבת ולחג" }, again: ["עריכת חלה קלועה לשבת ולחג"] },
  { file: "components/ProductOrganizer.jsx", role: "producer", at: `${EDIT}#products`, open: ["סידור וקבוצות"], send: "הוספה", locked: "nothing written yet" },
  { file: "components/RecipeForm.jsx", which: "new", role: "producer", at: "/producer/dashboard/recipes", open: ["מתכון חדש"], send: "שמירה", seenAt: "/producer/dashboard/recipes" },
  { file: "components/RecipeForm.jsx", which: "edit", role: "producer", at: "/producer/dashboard/recipes/[id]/edit", send: "שמירה", seenAt: "/producer/dashboard/recipes" },
  { file: "components/EventForm.jsx", which: "new", role: "producer", at: "/producer/dashboard/events/new", send: "פרסמו אירוע", seenAt: "/producer/dashboard/events", choose: ["בחירת מיקום", "איסוף — מרכז זכרון"] },
  { file: "components/EventForm.jsx", which: "edit", role: "producer", at: "/producer/dashboard/events/[id]/edit", send: "שמירה" },
  { file: "components/ExperienceForm.jsx", which: "new", role: "producer", at: "/producer/dashboard/experiences/new", send: "שלחו לאישור", seenAt: "/producer/dashboard/experiences", choose: ["מקום ציבורי"] },
  { file: "components/ExperienceForm.jsx", which: "edit", role: "producer", at: "/producer/dashboard/experiences/[id]/edit", send: "שמירה" },
  { file: "app/[locale]/producer/dashboard/group-buys/page.js", role: "producer", at: "/producer/dashboard/group-buys", open: ["קבוצת רכישה חדשה"], send: "צרו קבוצת רכישה", values: { "מחיר רגיל": "30" }, seenAt: "/producer/dashboard/group-buys" },
  { file: "components/group-buy/GroupBuyOwnerSettings.jsx", role: "producer", at: "/producer/dashboard/group-buys", open: ["הגדרות הצטרפות"], send: "שמירה", optional: "nothing in it is required" },
  { file: `${CARDS}/OffersCard.jsx`, role: "producer", at: "/producer/dashboard/offer", send: "שמירה", locked: "nothing chosen yet", optional: "nothing in it is required" },
  { file: "app/[locale]/producer/dashboard/offer/PostsCard.jsx", role: "producer", at: "/producer/dashboard/offer", send: "פרסום העדכון", locked: "nothing written yet" },
  { file: "app/[locale]/producer/dashboard/punch-card/page.js", role: "producer", at: "/producer/dashboard/punch-card", send: "הפעלת הכרטיסייה", locked: "the gift is not written yet" },
  { file: "components/dashboard/OpeningDateField.jsx", role: "producer", at: "/producer/dashboard", open: ["מצב העסק כרגע", "העסק עוד לא נפתח?"], send: "שמירה", as: "order-owner@example.com", again: ["מצב העסק כרגע"] },
  { file: "app/[locale]/producer/dashboard/page.js", which: "break", role: "producer", at: "/producer/dashboard", open: ["מצב העסק כרגע", "יציאה להפסקה"], send: "שמירה", again: ["מצב העסק כרגע"] },
  { file: "components/dashboard/staff/StaffCard.jsx", role: "producer", at: "/producer/dashboard/tools", open: ["#staff-card"], send: "שליחת קישור הצטרפות" },
  { file: "components/ReviewsSection.jsx", which: "reply", role: "producer", at: "/producer/dashboard/reviews", open: ["הוספת תגובה"], send: "שמירה", locked: "nothing written yet" },
  { file: "components/dashboard/RescueTab.jsx", which: "publish", role: "producer", at: "/producer/dashboard/rescue", open: ["#rescue-publish-open"], send: "#rescue-publish-today" },
  { file: "components/dashboard/RescueRoutineEditor.jsx", role: "producer", at: "/producer/dashboard/rescue/schedule", open: ["#rescue-schedule-add"], send: "#rescue-schedule-save", choose: ["#rescue-schedule-day-0"], again: ["#rescue-schedule-edit"], turn: "rescue" },
  { file: "components/dashboard/orders/OrderDestinationForm.jsx", role: "producer", at: `${ORDERS}?tab=settings`, open: ["#destinations", "#destinations-open", "destinations-channel:email"], send: "הוספה לרשימה" },
  { file: "components/dashboard/orders/OwnerNoteField.jsx", role: "producer", at: ORDERS, open: ["#order-more-toggle", "#owner-note-add"], send: "שמירה", optional: "nothing in it is required", again: [], turn: "the orders" },
  { file: "components/dashboard/orders/OrderPayments.jsx", role: "producer", at: ORDERS, open: ["#order-pay-toggle", "#order-payment-add"], send: "#order-payment-save", turn: "the orders" },
  { file: "components/dashboard/orders/OrderDialogs.jsx", which: "decline", role: "producer", at: ORDERS, open: ["#order-action-decline"], send: "לדחות", notSeen: SENT, turn: "the orders", complete: "a reason is chosen from the start", unsaved: "there is one waiting order, and \"propose\" sends it" },
  { file: "components/dashboard/orders/OrderDialogs.jsx", which: "propose", role: "producer", at: ORDERS, open: ["#order-action-propose"], send: "שליחת ההצעה", notSeen: "it goes to the customer", turn: "the orders" },
  { file: "components/dashboard/orders/OrderDialogs.jsx", which: "cancel", role: "producer", at: ORDERS, open: ["#order-more-toggle", "#order-action-cancel"], send: "לבטל את ההזמנה", notSeen: SENT, complete: "a reason is chosen from the start", turn: "the orders" },
  { file: `${CARDS}/CustomQuestionsCard.jsx`, role: "producer", at: `${EDIT}#questions`, send: "#questions-save", locked: "nothing written yet" },
  { file: "app/[locale]/producer/dashboard/edit/TagsCard.jsx", role: "producer", at: `${EDIT}#tags`, send: "שמירה", choose: ["גראס פד"], locked: "nothing changed yet" },
  { file: "app/[locale]/producer/dashboard/edit/SpecialHoursEditor.jsx", role: "producer", at: `${EDIT}#hours`, open: ["הוספת תאריך"], send: "#special-hours-save", locked: "nothing changed yet" },
  { file: "components/dashboard/edit/ExtraHoursEditor.jsx", role: "producer", at: `${EDIT}#hours`, open: ["#extra-hours-add"], send: "#extra-hours-save", optional: "nothing in it is required" },
  { file: "components/dashboard/edit/OrderWindowEditor.jsx", role: "producer", at: `${EDIT}#order-window`, send: "שמירה", choose: ["יום שלישי"], locked: "nothing changed yet" },
  { file: "components/CategoryRequestModal.jsx", role: "producer", at: `${EDIT}#categories`, open: ["category-search=זזזז", "ספרו לנו"], send: "שלחו בקשה", notSeen: SENT },
  { file: "components/dashboard/ProductVariantsField.jsx", role: "producer", at: `${EDIT}#products`, open: ["עריכת לחם כוסמין מלא", "פרטים נוספים", "#product-variant-add"], send: "#product-variant-save", optional: "nothing in it is required", again: ["עריכת לחם כוסמין מלא", "#product-variant-edit-row"] },
  { file: "components/dashboard/orders/OrderSettingsCard.jsx", role: "producer", at: `${ORDERS}?tab=settings`, send: "#orders-settings-save", values: { "עוסק": "512345679" }, as: "order-owner@example.com", open: ["הזמנות באתר"] },
  { file: "components/dashboard/RescueHoliday.jsx", role: "producer", at: "/producer/dashboard/rescue/schedule", send: "#rescue-holiday-save", open: ["#rescue-holiday-toggle"], turn: "rescue", locked: "no dates yet", notSeen: "it lists the pickup days inside the range, not its two ends" },
];

/** The team's screens. The rows that wait for the team come from backend/scripts/example_admin_queue.py. */
const EDIT_PAGE = "/admin/producers/[id]/edit";
const TO_DETACH = "/admin/producers/[id]/edit (to detach)";
const TO_INVITE = "/admin/producers/[id]/edit (to invite)";
const FIND = "חיפוש לפי שם או עיר";
const OPTIONAL_REASON = "the reason is not required";
const UNPUBLISHED = "the page that is not published yet";
const BUSINESS = {
  "admin-producer-address": "", // a search that moves the pin; its words are not kept
  "שנת הקמה": "1999", "מזהה Google Place": "ChIJform-check-0123456789", "עדכונים בוואטסאפ": "https://chat.whatsapp.com/formcheck0123456789AB",
  "טיקטוק": "formcheck", "אינסטגרם": "formcheck", "פייסבוק": "https://www.facebook.com/formcheck", "מספר רישיון": "1234567",
};
const TEAM: FormEntry[] = [
  { file: `${ADMIN}/content/page.js`, which: "category", role: "admin", at: "/admin/content", send: "+ הוסיפי", seenAt: "/admin/content", values: { "כתובת באנגלית": "form-check" }, choose: ["לא, לא דורשת"] },
  { file: `${ADMIN}/ai-visibility/page.js`, role: "admin", at: "/admin/ai-visibility", send: "להתחיל בדיקה", locked: "nothing written yet", unsaved: "it asks paid AI services, whose keys a test machine does not have" },
  { file: `${ADMIN}/experiences/page.js`, role: "admin", at: "/admin/experiences", open: ["שינויים"], send: "שליחת ההערות", notSeen: SENT },
  { file: `${ADMIN}/recipes/page.js`, role: "admin", at: "/admin/recipes", open: ["שינויים"], send: "שליחת ההערות", notSeen: SENT },
  { file: `${ADMIN}/kashrut/page.js`, role: "admin", at: "/admin/kashrut", open: ["דחי"], send: "דחי", optional: OPTIONAL_REASON, notSeen: SENT },
  { file: `${ADMIN}/name-change-requests/page.js`, role: "admin", at: "/admin/name-change-requests", open: ["#name-change-reject"], send: "#name-change-reject-confirm", optional: OPTIONAL_REASON, notSeen: SENT },
  { file: `${ADMIN}/outreach/page.jsx`, role: "admin", at: "/admin/outreach", open: ["+ ליד חדש"], send: "הוספה", seenAt: "/admin/outreach" },
  { file: `${ADMIN}/settings/ChecklistSettings.jsx`, which: "edit", role: "admin", at: "/admin/settings", open: ["עריכה: \"פרטים בסיסיים תקינים\""], send: "שמירת הרשימה", turn: "the checklist", again: [] },
  { file: `${ADMIN}/settings/ChecklistSettings.jsx`, which: "new", role: "admin", at: "/admin/settings", open: ["הוספת סעיף"], send: "שמירת הרשימה", turn: "the checklist", again: [] },
  { file: "components/admin/ProducerForm.jsx", which: "new", role: "admin", at: "/admin/producers/new", send: "שמירת טיוטה", choose: ["בתיאום מראש"], values: { ...BUSINESS, "Slug (URL)": "form-check-new", "טלפון": "0529000001", "אתר": "https://form-check-new.example.com", "אינסטגרם": "formchecknew" }, seenAt: "/admin/producers", again: ["producers-status:draft", `${FIND}=בדיקה של טופס`] },
  { file: "components/admin/ProducerForm.jsx", which: "edit", role: "admin", at: EDIT_PAGE, send: "שמירת השינויים", values: { ...BUSINESS, "Slug (URL)": "form-check-edit" } },
  { file: `${ADMIN}/producers/ProducerDecisionModal.jsx`, role: "admin", at: "/admin/producers", open: [`${FIND}=משק הזיתים של נועה`, "בקשת השלמה"], send: "#decision-submit", choose: ["מסמכים חסרים"], locked: "nothing chosen yet", notSeen: SENT },
  { file: `${ADMIN}/producers/SlugConfirmDialog.jsx`, role: "admin", at: "/admin/producers", open: [`${FIND}=מאפייה לאישור (דמו)`, "✓ אשר", "?אשרי בכל זאת"], send: "אישור ופרסום", values: { "slug": "form-check-approved" }, complete: "the address is suggested from the start", notSeen: "the business is published" },
  { file: "components/admin/DraftProductsPanel.jsx", role: "admin", at: DRAFT, open: ["מוצרים"], send: "#draft-product-add", seenAt: DRAFT, again: ["מוצרים"], turn: UNPUBLISHED },
  { file: "components/admin/AdminProductRenameButton.jsx", role: "admin", at: DRAFT, open: ["מוצרים", "#draft-product-rename"], send: "#draft-product-rename-save", turn: UNPUBLISHED, again: ["מוצרים"] },
  { file: "components/admin/OwnerInvitePanel.jsx", role: "admin", at: TO_INVITE, open: ["בעלות ופרסום", "#owner-invite-open"], send: "#owner-invite-submit", choose: ["קיבלתי אישור מפורש בכתב"], locked: "the name and the consent are missing", notSeen: SENT },
  { file: "components/admin/PublishWithConsentPanel.jsx", role: "admin", at: DRAFT, open: ["בעלות ופרסום"], send: "#consent-publish-submit", choose: ["יש בידי אישור מפורש"], locked: "the note and the consent are missing", turn: UNPUBLISHED, notSeen: "the page is published" },
  { file: "components/admin/OwnerDetachControl.jsx", role: "admin", at: TO_DETACH, open: ["בעלות ופרסום", "#owner-detach-open"], send: "#owner-detach-confirm", values: { "owner-detach-name": "מאפייה לניתוק (דמו)" }, locked: "the name is not typed yet", notSeen: "detaches the owner" },
  { file: "components/admin/AdminOrdersOnBehalfPanel.jsx", role: "admin", at: EDIT_PAGE, open: ["הזמנות"], send: "#orders-on-behalf-on", choose: ["בעלת העסק אישרה"], notSeen: "the owner's hours" },
  { file: "components/admin/AdminProductPriceButton.jsx", role: "admin", at: EDIT_PAGE, open: ["מוצרים", "שינוי מחיר: לחם מחמצת כפרי"], send: "#admin-product-price-save", optional: "with no price the product says \"מחיר בפנייה\"" },
  { file: "components/admin/AdminVerifiedPanel.jsx", role: "admin", at: EDIT_PAGE, open: ["תגים"], send: "#verified-grant", optional: "the document is not required", notSeen: "a badge" },
  { file: `${ADMIN}/producers/GooglePlaceLink.jsx`, role: "admin", at: "/admin/producers", open: [`${FIND}=משק הזיתים של נועה`, "רשימת בדיקה לפני אישור", "חפשי בגוגל"], send: "חיפוש", values: { "gpl-manual": "ChIJform-check-0123456789" }, locked: "nothing written yet", notSeen: "\"מקושר\" stands in its place" },
  { file: `${ADMIN}/videos/page.js`, role: "admin", at: "/admin/videos", send: "#video-reject", notSeen: SENT },
  { file: `${ADMIN}/settings/page.js`, role: "admin", at: "/admin/settings", open: ["מצב חופשה מופעל"], send: "שמרי מצב חופשה", locked: "no date of return yet", again: [] },
  { file: `${ADMIN}/producers/DeleteProducerDialog.jsx`, role: "admin", at: "/admin/producers", open: [`${FIND}=מאפייה למחיקה (דמו)`, "פעולות נוספות: מאפייה למחיקה (דמו)", "מחיקה"], send: "מחיקה", values: { "producer-delete-name": "מאפייה למחיקה (דמו)" }, locked: "the name is not typed yet", notSeen: "deletes a business" },
  { file: `${ADMIN}/social-posts/page.jsx`, role: "admin", at: "/admin/social-posts", open: ["סימון: עלה"], send: "שמירה", values: { "קישור": "https://www.instagram.com/p/formcheck01/" }, optional: "the link is not required", notSeen: "it leaves the queue" },
  { file: "components/admin/AdminProductImport.jsx", role: "admin", at: EDIT_PAGE, open: ["כלים"], send: "ייבוא כטיוטות", locked: "nothing written yet", values: { "": '[{"name":"בדיקה של ייבוא"}]' }, notSeen: "drafts" },
  { file: "components/admin/AdminPackagingStamps.jsx", role: "admin", at: "/admin/kashrut", send: "#admin-product-stamp-approve", locked: "no name of who supervises", notSeen: "it leaves the queue" },
];

export const FORMS: FormEntry[] = [...VISITOR, ...OWNER, ...TEAM];

const READS = "an AI service reads it, and a test machine has no key for one";
const OF_THE_SERVER = "the server itself keeps the photo, and a test machine has no picture service";

/** Every place that takes a photo or a file; a wrong file, a failing server, no network, and a photo that works. */
export const UPLOADS: UploadEntry[] = [
  { file: "app/[locale]/settings/page.jsx", role: "consumer", at: "/settings", input: "avatar-upload", saysSo: true },
  { file: "components/ReviewPhotoPicker.jsx", role: "consumer", at: "/[slug]", open: ["#reviews-star-4"], input: "review-photo-input" },
  { file: "components/dashboard/edit/cards/ImagesCard.jsx", role: "producer", at: `${EDIT}#images`, confirm: "העלאת התמונה" },
  { file: `${CARDS}/LogoCard.jsx`, role: "producer", at: `${EDIT}#images`, input: "logo-input" },
  { file: `${CARDS}/OwnerStoryCard.jsx`, role: "producer", at: `${EDIT}#owner-story`, input: "owner-photo-input" },
  { file: `${CARDS}/BadgeRequestForm.jsx`, role: "producer", at: `${EDIT}#license`, input: "-cert-input" },
  { file: "app/[locale]/producer/dashboard/offer/PostsCard.jsx", role: "producer", at: "/producer/dashboard/offer", input: "posts-image-input" },
  { file: "components/ProductsSection.jsx", role: "producer", at: `${EDIT}#products`, open: ["הוספת מוצר"], input: "product-image-input" },
  { file: "components/dashboard/ProductPhotosPanel.jsx", role: "producer", as: "order-owner@example.com", at: `${EDIT}#products`, open: ["הוספת תמונות"], input: "product-photos-input" },
  { file: "components/RecipeForm.jsx", role: "producer", at: "/producer/dashboard/recipes", open: ["מתכון חדש"] },
  { file: "components/EventForm.jsx", role: "producer", at: "/producer/dashboard/events/new" },
  { file: "components/ExperienceForm.jsx", role: "producer", at: "/producer/dashboard/experiences/new" },
  { file: "components/dashboard/RescueItemFields.jsx", role: "producer", at: "/producer/dashboard/rescue", open: ["#rescue-publish-open", "rescue-publish-kind:item"], input: "rescue-publish-item-image" },
  { file: "components/dashboard/PackagingStampField.jsx", role: "producer", at: `${EDIT}#products`, open: ["הוספת מוצר", "פרטים נוספים"], input: "product-stamp-upload" },
  { file: "components/producer/TestimonialsCard.jsx", role: "producer", at: "/producer/dashboard/reviews", input: "testimonials-input", to: "/producers/me/testimonials", onlyRefusals: OF_THE_SERVER },
  { file: "components/ListSources.jsx", which: "in the dashboard", role: "producer", at: `${EDIT}#products`, open: ["ייבוא מוצרים", "#menu-entry"], input: "menu-file-input", to: "/producers/me/menu-import/read", onlyRefusals: READS },
  { file: "components/MenuImportScreenshots.jsx", role: "producer", at: `${EDIT}#products`, open: ["ייבוא מוצרים", "#wolt-entry"], input: "wolt-file-input", onlyRefusals: READS },
  { file: "components/FormFillBox.jsx", role: "producer", at: "/producer/dashboard/events/new", open: ["#form-fill-event-toggle"], input: "form-fill-event-photo-input", onlyRefusals: READS },
  { file: "components/pricing/PricingAiFill.jsx", role: "guest", at: "/about/for-businesses/guides/product-pricing", open: ["#pricing-ai-fill"], input: "pricing-ai-photo-input", onlyRefusals: READS },
  { file: "components/ListSources.jsx", which: "at sign-up", role: "guest", at: "/register/producer?import=1", open: ["#import-way-menu", "העסק והתוכן"], input: "import-file", onlyRefusals: READS },
  { file: "app/[locale]/register/producer/steps/ImportOpener.jsx", role: "guest", at: "/register/producer?import=1", open: ["#import-way-wolt", "העסק והתוכן"], input: "import-wolt-file", onlyRefusals: READS },
  { file: "components/admin/ProducerForm.jsx", role: "admin", at: "/admin/producers/new" },
  { file: "components/admin/AdminLogoField.jsx", role: "admin", at: "/admin/producers/new", input: "admin-logo-input" },
  { file: "components/admin/AdminOwnerStoryFields.jsx", role: "admin", at: EDIT_PAGE, input: "admin-owner-photo-input" },
  { file: "components/admin/AdminProductImageButton.jsx", role: "admin", at: EDIT_PAGE, open: ["מוצרים"], input: "admin-product-image-input" },
  { file: "components/admin/AdminKashrutPanel.jsx", role: "admin", at: EDIT_PAGE, open: ["תגים"], input: "kashrut-grant-file" },
  { file: "components/admin/PublishWithConsentPanel.jsx", role: "admin", at: DRAFT, open: ["בעלות ופרסום"], input: "consent-publish-screenshot", onlyRefusals: "the panel says the screenshot is attached, with a link, and draws no picture" },
];

/** Fields that take a file and are not in UPLOADS, with the reason. */
export const NOT_UPLOADS: Record<string, string> = {
  "components/PhotoField.jsx": "the shared control itself; every screen that uses it is listed here or in UPLOADS",
  "components/MenuRowPhoto.jsx": `drawn on the rows of a menu that was read; ${READS}`,
  "components/owner-assistant/OwnerAssistantPanel.jsx": READS,
  "components/CatalogSync.jsx": "a price list and not a photo; __tests__/CatalogSync.test.jsx sends one",
};

const SEARCH = "it searches or narrows a list, and saves nothing";
const ASSISTANT = "a question to the assistant; the answer is the result and nothing is saved";
const FILE = "it takes only a file; checked with the photos, in UPLOADS";

const PART = "a field that a listed form draws; sent and checked with it";
const STEP = "a later step of the registration; flows/28 and 29 go through all of them";
const CODE = "asks for a code from a phone, an email or a device; its own flow spec holds the code";

const BY_ITSELF = "each field in it saves by itself when it is changed";

/** Files that draw a field and are not in the check, with the reason. */
export const NOT_FORMS: Record<string, string> = {
  "app/[locale]/admin/approvals/DecisionDialogs.jsx": "a decision on whichever item waits first, which the forms above need waiting too; __tests__/AdminApprovals.test.jsx",
  "app/[locale]/admin/approvals/ItemBody.jsx": "a decision on whichever item waits first, which the forms above need waiting too; __tests__/AdminApprovals.test.jsx",
  "components/dashboard/ProductSaleField.jsx": "the fields are drawn only after \"להוסיף הנחה\" and a choice, on a saved product (ProductSaleField.test.jsx)",
  "components/dashboard/ProductQtyPercentField.jsx": "the fields are drawn only after \"להוסיף הנחה\" and a choice, on a saved product (ProductQtyPercentField.test.jsx)",
  "components/dashboard/ProductMultiBuyField.jsx": "the fields are drawn only after \"להוסיף הנחה\" and a choice, on a saved product (ProductMultiBuyField.test.jsx)",
  "components/auth/SignInAgainForm.jsx": "the check signs in through it over every form behind a sign-in (_form-check.ts signInAgain)",
  "components/rescue/RescueReview.jsx": "the E2E build runs with the rescue pilot off, so its page is a 404; __tests__/RescueReviewWords.test.jsx sends it",
  "components/producer/OpeningQuestion.jsx": "one optional question, drawn only while a shop waits for approval, and the example data has no such shop; __tests__/OpeningQuestion.test.jsx sends it, closes it and fails it",
  "components/dashboard/orders/OrderProductsCard.jsx": BY_ITSELF,
  "components/dashboard/orders/DailyLimitField.jsx": BY_ITSELF,
  "components/dashboard/orders/ProductsBulkBar.jsx": BY_ITSELF,
  "app/[locale]/admin/copy/CopyScreenClient.jsx": SEARCH,
  "app/[locale]/admin/emails/page.jsx": SEARCH,
  "app/[locale]/admin/emails/HolidayEmails.jsx": "its send time must fall in the month before the holiday, so which date is right moves with the calendar; __tests__/AdminHolidayEmails.test.jsx saves one and has one refused",
  "app/[locale]/admin/help/page.jsx": SEARCH,
  "app/[locale]/admin/producers/AdminProducersToolbar.jsx": SEARCH,
  "app/[locale]/admin/reviews/page.jsx": SEARCH,
  "components/producer/DashboardSearch.jsx": SEARCH,
  "app/[locale]/admin/users/page.js": SEARCH,
  "app/[locale]/help/HelpClient.jsx": SEARCH,
  "app/[locale]/producer/[id]/components/BusinessQuickFind.jsx": SEARCH,
  "components/HeroSearch.jsx": SEARCH,
  "components/OfferScopedSearch.jsx": SEARCH,
  "components/OrderDateRow.jsx": SEARCH,
  "components/ProducersClient.jsx": SEARCH,
  "components/dashboard/orders/OrderSearch.jsx": SEARCH,
  "components/dashboard/orders/OrderFiles.jsx": "picks the month of a file to download; nothing is saved",
  "components/public/ProductSearch.jsx": SEARCH,
  "app/[locale]/producer/[id]/components/BusinessChatPrompt.jsx": ASSISTANT,
  "components/ChatWidget.jsx": ASSISTANT,
  "components/owner-assistant/OwnerAssistantPanel.jsx": ASSISTANT,
  "components/dashboard/edit/cards/ImagesCard.jsx": FILE,
  "app/[locale]/producer/dashboard/edit/cards/LogoCard.jsx": FILE,
  "app/[locale]/producer/dashboard/edit/cards/BadgeRequestForm.jsx": FILE,
  "components/CatalogSync.jsx": "it has no field: one press connects a sheet, runs it again or disconnects it (CatalogSync.test.jsx, MenuImport.test.jsx)",
  "components/ListSources.jsx": "a file or a link that the server reads; nothing is saved (MenuImport.test.jsx, SignupImportOpener.test.jsx)",
  "components/dashboard/ProductPhotosPanel.jsx": FILE,
  "components/producer/TestimonialsCard.jsx": FILE,
  "components/admin/AdminProductImageButton.jsx": FILE,
  "app/[locale]/register/producer/steps/DetailsStep.jsx": STEP,
  "app/[locale]/register/producer/steps/ReferralSourceField.jsx": STEP,
  "app/[locale]/register/producer/steps/StoryStep.jsx": STEP,
  "app/[locale]/register/producer/steps/ImportOpener.jsx": ASSISTANT,
  "components/FormFillBox.jsx": ASSISTANT,
  "components/PageFillPanel.jsx": ASSISTANT,
  "components/ProductGroupSuggest.jsx": ASSISTANT,
  "components/pricing/PricingAiFill.jsx": ASSISTANT,
  "app/[locale]/claim/ClaimPhoneCode.jsx": CODE,
  "app/[locale]/owner-invite/OwnerInviteExistingAccount.jsx": CODE,
  "components/PhoneVerifyCard.jsx": CODE,
  "components/PasskeyRecoveryPanel.jsx": CODE,
  "app/[locale]/admin/settings/PasskeySettings.jsx": CODE,
  "components/PasswordInput.jsx": PART,
  "components/dashboard/orders/OrderEditDialog.jsx": "plus and minus on what was ordered; its one typed field, the final price, shows only for a product priced as an estimate, and OrderEdit.test.jsx sends it empty and right",
  "components/dashboard/BulkPricePanel.jsx": "choosing products, then a page of new prices, then saving: two buttons, and the nightly presses one; __tests__/BulkPricePanel.test.jsx sends it empty and right",
  "components/dashboard/orders/OrderLate.jsx": "one tap on a new hour for an order on its way; the hour is picked, not typed (OrderLate.test.jsx)",
  "app/[locale]/order/[id]/OrderAskChange.jsx": "a time that is picked and one address line; OrderAskChange.test.jsx sends it empty, half filled, right and refused",
  "components/dashboard/orders/OrderTracking.jsx": "one field, the number of a parcel that already left; empty takes the number off, and OrderParcel.test.jsx sends it empty, right and refused",
  "components/dashboard/orders/ProductPairsField.jsx": PART,
  "components/dashboard/orders/FreeLines.jsx": "adds a line to an order on the page; the order itself is sent by the order sheet",
  "components/dashboard/orders/WindowRow.jsx": PART,
  "components/PricingCalculator.jsx": "it counts on the page itself and saves nothing",
  "components/ReviewCardCanvas.jsx": "words on a picture to download; nothing is saved",
  "components/producer/FeedPostCanvas.jsx": "words on a picture to download; nothing is saved",
  "components/admin/AdminLinkPanel.jsx": "a link to copy; the field cannot be typed in",
  "components/join/PresenceLookup.jsx": SEARCH,
  "app/[locale]/admin/producers/AdminDraftClaimActions.jsx": "a message to copy; the field only shows it",
  "components/group-buy/GroupBuyOutsideCounts.jsx": "saves when the number is left, with no send button; __tests__/GroupBuyOutsideCounts.test.jsx",
  "components/dashboard/google-profile/GoogleProfileLink.jsx": "NOT CHECKED: drawn only where a Google Places key is set, and the nightly has none",
  "components/producer/BillingReceiptDetails.jsx": "drawn once BILLING_NOTICES_OPEN in backend/app/pricing.py is on; off today; __tests__/BillingReceiptDetails.test.jsx",
  "components/producer/BillingStatements.jsx": "not drawn until charging starts (state \"launch\", backend/app/pricing.py); __tests__/BillingStatements*.test.jsx",
  "components/IdentityReauth.jsx": "NOT CHECKED: a password asked before a passkey is added, and passkeys are switched off; __tests__/OwnerPasskeyCard.test.jsx",
  "components/AlertPrefsPanel.jsx": "switches, and a phone number that opens the code step; __tests__/AlertPrefs*.test.jsx",
  "components/admin/AdminKashrutPanel.jsx": "it is sent only with a photo; the photo is checked in UPLOADS",
  "components/admin/AdminProductSourcePicker.jsx": "saves on the choice, with no send button",
  "components/admin/BillingPayments.jsx": "drawn once PAYMENT_REQUESTS_OPEN is on; off today (backend/app/pricing.py); __tests__/BillingPayments.test.jsx",
  "components/admin/BillingStatementsAdmin.jsx": "not drawn until charging starts (state \"launch\", backend/app/pricing.py); __tests__/BillingStatements*.test.jsx",
};
