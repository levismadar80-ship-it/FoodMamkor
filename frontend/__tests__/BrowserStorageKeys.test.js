/**
 * MEH-4467 (OWASP ASVS 5.0 V14.3.1): what the site keeps in the browser.
 * Every key the code writes is in one of the two lists of
 * lib/browser-storage.js, and a sign-out removes the ones about the person.
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import {
  forgetPersonalStorage,
  GOES_ON_SIGN_OUT,
  keyIsIn,
  STAYS_ON_THE_DEVICE,
} from "@/lib/browser-storage";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FOLDERS = ["app", "components", "hooks", "lib"];
// Helpers that get the key from their caller: the names they are called with.
const KEYS_FROM_THE_CALLER = {
  "components/PhoneVerifyCard.jsx": ["mehamakor.otp_sent_at", "mehamakor.user_otp_sent_at"],
  "hooks/useFirstMoment.js": ["mehamakor.first_moments.ID"],
  "lib/contact-history.js": ["contact_history", "review_nudge_done"],
  "lib/owner-assistant-store.js": ["mehamakor:owner-assistant:ID"],
  "lib/presence-saved.js": ["mehamakor.presence_check", "mehamakor.presence_score"],
  // Its callers' writeGateCache(KEY, …) are read below as writes of their own.
  "lib/nav-gate-cache.js": [],
  "lib/use-hub-nav-gate.js": ["meh_group_buys_any", "meh_rescue_offers_any"],
};

const sources = FOLDERS.flatMap((folder) =>
  readdirSync(join(ROOT, folder), { recursive: true })
    .map((name) => join(folder, String(name)))
    .filter((name) => /\.(js|jsx|ts|tsx)$/.test(name) && !name.includes("__tests__"))
    .map((name) => ({ name: name.replaceAll("\\", "/"), text: readFileSync(join(ROOT, name), "utf8") })),
);

/** "x", `x${id}` or a const that holds one of them → the key, ids as «ID». */
function keyOf(expression, text) {
  const literal = expression.match(/^["'`](.*)["'`]$/)?.[1];
  if (literal !== undefined) {
    return literal.replaceAll(/\$\{([^}]*)\}/g, (_, name) =>
      (/^[A-Z_]+$/.test(name) && constant(name, text)) || "ID");
  }
  if (/^PREFIX \+ /.test(expression)) return `${constant("PREFIX", text)}ID`;
  const name = expression.match(/^\w+/)?.[0];
  return name ? constant(name, text) : null;
}

function constant(name, text) {
  const here = new RegExp(`(?:const ${name} =|function ${name}\\()[^"'\`;]*?(["'\`][^"'\`]+["'\`])`);
  const found = text.match(here)?.[1];
  if (found) return keyOf(found, text);
  const other = text.match(new RegExp(`const ${name} = ([A-Z_]+);`))?.[1];
  if (other) return constant(other, text);
  if (!new RegExp(`import[^;]*\\b${name}\\b[^;]*from`).test(text)) return null;
  const owner = sources.find((file) => file.text.includes(`export const ${name} =`));
  return owner ? constant(name, owner.text) : null;
}

const writes = sources.flatMap(({ name, text }) =>
  [...text.matchAll(/(?:(?:[sS]torage|store)\s*\??\.setItem|\bwriteGateCache)\(([^,]+),/g)].flatMap(([, expression]) =>
    (KEYS_FROM_THE_CALLER[name] ?? [keyOf(expression.trim(), text)]).map((key) => ({
      where: `${name}: ${expression.trim()}`,
      key,
    })),
  ),
);

describe("the list of what the site keeps in the browser", () => {
  it("finds the writes it is about", () => {
    const keys = writes.map(({ key }) => key);
    expect(keys).toEqual(expect.arrayContaining(["token", "theme", "meh_cart_ID", "list-return:ID"]));
  });

  it("every key the code writes is in exactly one list", () => {
    const wrong = writes.filter(
      ({ key }) =>
        !key || keyIsIn(key, GOES_ON_SIGN_OUT) === keyIsIn(key, STAYS_ON_THE_DEVICE),
    );
    expect(wrong, "add the key to GOES_ON_SIGN_OUT or STAYS_ON_THE_DEVICE in lib/browser-storage.js").toEqual([]);
  });

  it("no list names a key nobody writes", () => {
    const written = writes.map(({ key }) => key).filter(Boolean);
    const unused = [...GOES_ON_SIGN_OUT, ...STAYS_ON_THE_DEVICE].filter(
      (name) => !written.some((key) => keyIsIn(key, [name])),
    );
    // Written by releases before this one: «user» is still removed from old
    // browsers; «favorite_hint_shown» is still read by lib/use-home-page.js
    // (its write left with the first-save hint, MEH-3135).
    expect(unused).toEqual(["user", "favorite_hint_shown"]);
  });
});

describe("a sign-out", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("removes what is hers and leaves what is the device's", () => {
    localStorage.setItem("meh_cart_p1", "x");
    localStorage.setItem("meh_cart_p2", "x");
    localStorage.setItem("mehamakor:owner-assistant:u1", "x");
    localStorage.setItem("personal_match_v1", "x");
    localStorage.setItem("wa_clicked_p1", "1");
    sessionStorage.setItem("meh_order_again", "x");
    localStorage.setItem("theme", "dark");
    sessionStorage.setItem("mehamakor.claimToken", "x");
    forgetPersonalStorage();
    expect(Object.keys(localStorage)).toEqual(["theme"]);
    expect(Object.keys(sessionStorage)).toEqual(["mehamakor.claimToken"]);
  });
});
