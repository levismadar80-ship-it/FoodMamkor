import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// MEH-3127 — the right phone keyboard and the browser's saved-details offer on
// the fields where it is the PERSON'S OWN name / email / phone / password.
// (The business phone on «המליצו» and the admin business form stay without
// autoComplete on purpose: autofill would put her own details there.)
//
// Contact / recommend (suggester) / report-info name+email got theirs in
// MEH-3112 (#4473), which also guards them.
//
// Each case names the element by an anchor unique to it (its id, testid or a
// line inside it) and reads the WHOLE JSX element around that anchor, from
// its opening `<` to its `/>`, so an attribute on a neighbouring field can't
// satisfy the check.

function element(file, anchor) {
  const src = readFileSync(path.join(__dirname, "..", file), "utf8");
  const at = src.indexOf(anchor);
  if (at < 0) throw new Error(`anchor not found in ${file}: ${anchor}`);
  if (src.indexOf(anchor, at + 1) >= 0) throw new Error(`anchor not unique in ${file}: ${anchor}`);
  const start = src.lastIndexOf("<", at);
  const end = src.indexOf("/>", at);
  return src.slice(start, end);
}

const CASES = [
  ["business signup phone", "app/[locale]/register/producer/steps/DetailsStep.jsx", 'id="producer-phone"', { type: "tel", autoComplete: "tel" }],
  ["user signup name", "app/[locale]/register/RegisterClient.jsx", 'data-testid="register-name"', { autoComplete: "name" }],
  ["user signup email", "app/[locale]/register/RegisterClient.jsx", 'data-testid="register-email"', { type: "email", autoComplete: "email" }],
  ["forgot-password email", "app/[locale]/forgot-password/ForgotPasswordClient.jsx", 'data-testid="forgot-email"', { type: "email", autoComplete: "email" }],
  ["reset-password confirm", "app/[locale]/reset-password/ResetPasswordClient.jsx", "value={confirm}", { autoComplete: "new-password" }],
  ["settings name", "app/[locale]/settings/page.jsx", 'id="profile-name"', { autoComplete: "name" }],
  ["settings phone", "app/[locale]/settings/page.jsx", 'id="profile-phone"', { type: "tel", autoComplete: "tel" }],
  ["alerts phone", "components/AlertPrefsPanel.jsx", "value={phoneInput}", { type: "tel", autoComplete: "tel" }],
  ["footer newsletter email", "components/Footer.jsx", 'id="footer-newsletter-email"', { type: "email", autoComplete: "email" }],
  ["admin lead phone", "app/[locale]/admin/outreach/page.jsx", 'placeholder={t("outreach.modal_add.phone_placeholder")}', { type: "tel" }],
];

describe("form fields open the right keyboard and offer saved details (MEH-3127)", () => {
  it.each(CASES)("%s", (_name, file, anchor, want) => {
    const el = element(file, anchor);
    // EmailField and PhoneField carry the type themselves (FieldTypeOwner.test.js).
    const owned = { EmailField: "email", PhoneField: "tel" }[el.match(/^<(\w+)/)[1]];
    for (const [attr, value] of Object.entries(want)) {
      if (attr === "type" && owned) {
        expect(owned).toBe(value);
        continue;
      }
      expect(el, `${attr}="${value}"`).toMatch(new RegExp(`\\s${attr}="${value}"`));
    }
  });

  it("the admin lead phone does NOT offer her own number (it's the business's)", () => {
    expect(element("app/[locale]/admin/outreach/page.jsx", 'placeholder={t("outreach.modal_add.phone_placeholder")}')).not.toContain("autoComplete");
  });
});

// MEH-4467 (WCAG 2.2, 3.3.7 «Redundant entry»): a signed-in person is not asked
// to type a name, email or phone her account already holds. Every file with
// such a field of her own says here where the value comes from: `account` (filled
// from the signed-in account), `carried` (from the page before), or `none: why`.
// Read as text on purpose: this is a register of files, and what each form does
// is held by its own test. It does not see a field with no autoComplete.
const FILLED_FROM = {
  "components/producer/BillingReceiptDetails.jsx": "none: the address for receipts, kept with the receipt details and shown again on edit",
  "app/[locale]/contact/ContactClient.jsx": "account",
  "app/[locale]/forgot-password/ForgotPasswordClient.jsx": "carried",
  "app/[locale]/login/LoginClient.jsx": "none: nobody is signed in yet",
  "app/[locale]/my-orders/GuestOrdersByPhone.jsx": "none: the field shows only when the account has no phone",
  "app/[locale]/owner-invite/OwnerInviteClient.jsx": "none: from the invite when it names an address; else the account is made here",
  "app/[locale]/recommend/OwnBusinessRequestClient.jsx": "none: not filled yet, with the thread on requests sent to us (MEH-4467)",
  "app/[locale]/recommend/RecommendClient.jsx": "account",
  "app/[locale]/register/RegisterClient.jsx": "none: the account is made here",
  "app/[locale]/register/producer/steps/AccountStep.jsx": "none: the account is made here; a signed-in person skips the step",
  "app/[locale]/register/producer/steps/DetailsStep.jsx": "account",
  "app/[locale]/settings/page.jsx": "account",
  "components/AlertPrefsPanel.jsx": "none: the field shows only when the account has no phone",
  "components/BusinessReportDialog.jsx": "account",
  "components/DeliveryWaitlistForm.jsx": "account",
  "components/EmailChangeForm.jsx": "none: a new address is the point of the form",
  "components/Footer.jsx": "none: on every page, so her address would show on each one; the browser offers it",
  "components/OwnershipRequestModal.jsx": "account",
  "components/RegistrationCta.jsx": "account",
  "components/ReportInfoModal.jsx": "account",
  "components/ReviewReportMenu.jsx": "account",
  "components/auth/SignInAgainForm.jsx": "none: nobody is signed in; «שכחתי סיסמה» opens a new tab, which memory does not reach",
  "components/public/OrderSheetChoices.jsx": "account",
  "components/public/OrderSheetPhone.jsx": "account",
};

const OWN_FIELD = /autoComplete="(?:name|email|tel|username)"/;

/** Every .jsx under app/ and components/ with a field for the person's own details. */
function filesAskingForOwnDetails() {
  const root = path.join(__dirname, "..");
  return ["app", "components"]
    .flatMap((dir) => readdirSync(path.join(root, dir), { recursive: true }).map((f) => `${dir}/${String(f).split(path.sep).join("/")}`))
    .filter((f) => f.endsWith(".jsx") && !f.startsWith("app/[locale]/dev/") && !/^components\/ui\/(Email|Phone)Field\.jsx$/.test(f)) // the fields themselves, not a form
    .filter((f) => OWN_FIELD.test(readFileSync(path.join(root, f), "utf8")))
    .sort();
}

describe("no form asks again for what the account holds (MEH-4467, WCAG 3.3.7)", () => {
  it("every form with a name, email or phone field says where its value comes from", () => {
    expect(filesAskingForOwnDetails()).toEqual(Object.keys(FILLED_FROM).sort());
  });

  it.each(Object.entries(FILLED_FROM))("%s: a known source or a reason", (_file, source) => {
    expect(source).toMatch(/^(account|carried|none: .{15,})$/);
  });
});
