/**
 * MEH-4141 — the «הוסף למהמקור» extension adds to a draft that already
 * exists: the button's draft menu (draftChoices: 0 / 1 / many drafts, the
 * matching Instagram first), the edit-page URL (draftUrl), the fill rule
 * (toDraftFill: empty fields only, notes appended), the page → extension
 * announce (announceDraft) and the edit page's hook (useDraftImport).
 */
import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { NextIntlClientProvider, useTranslations } from "next-intl";
import he from "../messages/he.json";
import { announceDraft, readImportHash, toDraftFill } from "@/lib/extension-import";
import useDraftImport from "@/components/admin/useDraftImport";
import { shown } from "./helpers/shown-text";

/** @type {any} */
let R;
beforeAll(async () => {
  await import("../../extensions/add-to-mehamakor/reader.js");
  R = globalThis.MehamakorReader;
});
afterEach(() => window.history.replaceState(null, "", "/"));

const ID_A = "0b6f2a4e-5d1c-4a8e-9f3b-2c7d1e0a9b84";
const ID_B = "1c7f3b5f-6e2d-4b9f-8a4c-3d8e2f1b0c95";
const ID_C = "2d8a4c6a-7f3e-4cab-9b5d-4e9f3a2c1da6";
const ID_D = "3e9b5d7b-8a4f-4dbc-8c6e-5fa04b3d2eb7";
const PROD = "https://mehamakor.co.il";
const STAGING = "https://staging.mehamakor.co.il";
const notes = { header: "H", source: "S", address: "A", externalCategory: "C", hours: "O", photos: "P" };
const categories = [{ id: 20, slug: "honey" }, { id: 4, slug: "bread" }];
const IMPORT = {
  v: 1,
  source: "instagram",
  name: "דבש הרמה",
  phone: "052-123-4567",
  description: "דבוראים ברמת הגולן",
  instagram: "dvash_harama",
  website: "https://dvash.co.il/",
  source_url: "https://www.instagram.com/dvash_harama/",
  category_slugs: ["honey"],
};
const hashOf = (obj) => "#import=" + R.encodePayload(obj);

describe("draftChoices — the drafts the button offers", () => {
  const d = (id, at, extra = {}) => ({ id, name: id.slice(0, 4), instagram: "", origin: PROD, at, ...extra });

  it("0 drafts → none (the click goes straight to a new draft)", () => {
    expect(R.draftChoices([], PROD, "x")).toEqual([]);
    expect(R.draftChoices(undefined, PROD, "x")).toEqual([]);
  });

  it("1 draft on another site, or with a bad id → none", () => {
    expect(R.draftChoices([d(ID_A, 1, { origin: STAGING })], PROD, "")).toEqual([]);
    expect(R.draftChoices([d("12", 1)], PROD, "")).toEqual([]);
  });

  it("1 draft on this site → offered", () => {
    expect(R.draftChoices([d(ID_A, 1)], PROD, "").map((x) => x.id)).toEqual([ID_A]);
  });

  it("many → at most 3, the one whose Instagram is this profile first, then newest", () => {
    const list = [d(ID_A, 4), d(ID_B, 3), d(ID_C, 2), d(ID_D, 1, { instagram: "@Dvash_Harama" })];
    expect(R.draftChoices(list, PROD, "dvash_harama").map((x) => x.id)).toEqual([ID_D, ID_A, ID_B]);
    expect(R.draftChoices(list, PROD, "").map((x) => x.id)).toEqual([ID_A, ID_B, ID_C]);
  });
});

describe("draftUrl with a draft id", () => {
  it("opens that draft's edit page; anything but a UUID opens a new form", () => {
    expect(R.draftUrl("production", { v: 1 }, ID_A).startsWith(`${PROD}/admin/producers/${ID_A}/edit#import=`)).toBe(true);
    expect(R.draftUrl("production", { v: 1 }, "../../x").startsWith(`${PROD}/admin/producers/new#import=`)).toBe(true);
    expect(R.draftUrl("production", { v: 1 }, null).startsWith(`${PROD}/admin/producers/new#import=`)).toBe(true);
  });
});

describe("toDraftFill — only what the draft is missing", () => {
  const imp = () => /** @type {any} */ (readImportHash(hashOf(IMPORT)));

  it("an empty draft takes every field, the categories and a note", () => {
    const out = toDraftFill(imp(), { name: "", phone: null, categories: [], admin_notes: null }, { categories, notes });
    expect(out).toMatchObject({ name: "דבש הרמה", phone: "0521234567", instagram: "dvash_harama", category_ids: [20] });
    expect(out.admin_notes.split("\n")[0]).toBe("H");
  });

  it("a stored value is never replaced; categories stay; old notes are kept above the new lines", () => {
    const producer = {
      name: "מיכליש",
      phone: "0501111111",
      description: "  ",
      instagram: "",
      website: "https://old.example/",
      categories: [{ id: 4 }],
      admin_notes: "הערה ישנה\n",
    };
    const out = toDraftFill(imp(), producer, { categories, notes });
    expect(out).not.toHaveProperty("name");
    expect(out).not.toHaveProperty("phone");
    expect(out).not.toHaveProperty("website");
    expect(out).not.toHaveProperty("category_ids");
    expect(out).toMatchObject({ description: "דבוראים ברמת הגולן", instagram: "dvash_harama" });
    expect(out.admin_notes.startsWith("הערה ישנה\n\nH\nS: https://www.instagram.com/dvash_harama/")).toBe(true);
  });
});

describe("announceDraft", () => {
  it("tells the bridge which draft is open, again when it says it is ready, and stops on cancel", () => {
    const posted = [];
    const spy = vi.spyOn(window, "postMessage").mockImplementation((data) => posted.push(data));
    const stop = announceDraft(window, { id: ID_A, name: "מיכליש", instagram: "michalish" });
    expect(posted).toEqual([{ type: "mehamakor-ext:draft-open", id: ID_A, name: "מיכליש", instagram: "michalish" }]);
    const ready = () => window.dispatchEvent(new MessageEvent("message", { data: { type: "mehamakor-ext:ready" }, source: window, origin: window.location.origin }));
    window.dispatchEvent(new MessageEvent("message", { data: { type: "mehamakor-ext:ready" }, source: window, origin: "https://evil.example" }));
    expect(posted).toHaveLength(1);
    ready();
    expect(posted).toHaveLength(2);
    stop();
    ready();
    expect(posted).toHaveLength(2);
    spy.mockRestore();
  });
});

describe("useDraftImport on the edit page", () => {
  /** @param {{ producer: any, formKey?: number }} props */
  function Probe({ producer, formKey = 0 }) {
    const t = useTranslations("admin");
    const { notice, prefill, onApplied } = useDraftImport({ producer, ready: true, categories, t, formKey });
    return (
      <div>
        {notice}
        <pre data-testid="prefill">{JSON.stringify(prefill)}</pre>
        <button type="button" data-testid="applied" onClick={onApplied} />
      </div>
    );
  }
  const tree = (producer, formKey = 0) => (
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <Probe producer={producer} formKey={formKey} />
    </NextIntlClientProvider>
  );
  const wrap = (producer) => render(tree(producer));
  const E = he.admin.producers.edit.import;

  it("a draft: fills its empty fields, shows the banner, clears the fragment", () => {
    const spy = vi.spyOn(window, "postMessage").mockImplementation(() => {});
    window.history.replaceState(null, "", `/admin/producers/${ID_A}/edit${hashOf(IMPORT)}`);
    wrap({ id: ID_A, status: "draft", name: "מיכליש", phone: "", categories: [], admin_notes: "" });
    expect(screen.getByTestId("extension-draft-banner").textContent).toBe(shown(E.banner.replace("{source}", "אינסטגרם")));
    const prefill = JSON.parse(screen.getByTestId("prefill").textContent || "null");
    expect(prefill).toMatchObject({ phone: "0521234567", category_ids: [20] });
    expect(prefill).not.toHaveProperty("name");
    expect(window.location.hash).toBe("");
    spy.mockRestore();
  });

  it("not a draft, with a logo: nothing is filled, the notice says so", () => {
    const spy = vi.spyOn(window, "postMessage").mockImplementation(() => {});
    window.history.replaceState(null, "", `/admin/producers/${ID_A}/edit${hashOf(IMPORT)}`);
    wrap({ id: ID_A, status: "approved", name: "חי", phone: "", logo_url: "https://res.cloudinary.com/x/logo.jpg" });
    expect(screen.getByTestId("extension-draft-banner").textContent).toBe(shown(E.not_draft));
    expect(screen.getByTestId("prefill").textContent).toBe("null");
    // A live page does not announce itself as a draft.
    expect(spy).not.toHaveBeenCalledWith(expect.objectContaining({ type: "mehamakor-ext:draft-open" }), expect.anything());
    spy.mockRestore();
  });

  it("the fragment waits for the draft to load, then is read once and cleared", () => {
    const spy = vi.spyOn(window, "postMessage").mockImplementation(() => {});
    window.history.replaceState(null, "", `/admin/producers/${ID_A}/edit${hashOf(IMPORT)}`);
    const { rerender } = render(tree(null));
    expect(window.location.hash).not.toBe("");
    expect(screen.queryByTestId("extension-draft-banner")).toBeNull();
    rerender(tree({ id: ID_A, status: "draft", name: "מיכליש", phone: "" }));
    expect(window.location.hash).toBe("");
    expect(JSON.parse(screen.getByTestId("prefill").textContent || "null")).toMatchObject({ phone: "0521234567" });
    spy.mockRestore();
  });

  it("a remounted form (a «ספרו לנו» save) gets nothing: the note is not appended twice", () => {
    const spy = vi.spyOn(window, "postMessage").mockImplementation(() => {});
    window.history.replaceState(null, "", `/admin/producers/${ID_A}/edit${hashOf(IMPORT)}`);
    const draft = { id: ID_A, status: "draft", name: "מיכליש", phone: "", admin_notes: "" };
    const { rerender } = render(tree(draft, 0));
    expect(screen.getByTestId("prefill").textContent).not.toBe("null");
    fireEvent.click(screen.getByTestId("applied")); // the form took the values
    rerender(tree({ ...draft, admin_notes: "saved elsewhere" }, 1));
    expect(screen.getByTestId("prefill").textContent).toBe("null");
    expect(screen.queryByTestId("extension-draft-banner")).toBeNull();
    spy.mockRestore();
  });

  it("no fragment: no notice, no prefill", () => {
    const spy = vi.spyOn(window, "postMessage").mockImplementation(() => {});
    wrap({ id: ID_A, status: "draft", name: "מיכליש" });
    expect(screen.queryByTestId("extension-draft-banner")).toBeNull();
    expect(screen.getByTestId("prefill").textContent).toBe("null");
    spy.mockRestore();
  });
});

describe("useDraftImport — the profile picture as the logo (MEH-3611)", () => {
  const KEY = "a".repeat(32);
  const JPEG = "data:image/jpeg;base64,/9j/4AAQ";
  function LogoProbe({ producer }) {
    const t = useTranslations("admin");
    const { logoCandidate } = useDraftImport({ producer, ready: true, categories, t });
    return <pre data-testid="logo">{String(logoCandidate)}</pre>;
  }
  const show = (producer) =>
    render(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <LogoProbe producer={producer} />
      </NextIntlClientProvider>,
    );
  const answer = () =>
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "mehamakor-ext:photos", key: KEY, photos: [], logo: JPEG },
          source: window,
          origin: window.location.origin,
        }),
      );
    });

  it("a draft: the picture the extension brought is offered as the logo", () => {
    const spy = vi.spyOn(window, "postMessage").mockImplementation(() => {});
    window.history.replaceState(null, "", `/admin/producers/${ID_A}/edit${hashOf({ ...IMPORT, photos_key: KEY })}`);
    show({ id: ID_A, status: "draft", name: "מיכליש", phone: "" });
    expect(screen.getByTestId("logo").textContent).toBe("null");
    answer();
    expect(screen.getByTestId("logo").textContent).toBe(JPEG);
    spy.mockRestore();
  });

  it("a live business that already has a logo: no logo is offered, and it is not announced", () => {
    const spy = vi.spyOn(window, "postMessage").mockImplementation(() => {});
    window.history.replaceState(null, "", `/admin/producers/${ID_A}/edit${hashOf({ ...IMPORT, photos_key: KEY })}`);
    show({ id: ID_A, status: "approved", name: "חי", phone: "", logo_url: "https://res.cloudinary.com/x/logo.jpg" });
    answer();
    expect(screen.getByTestId("logo").textContent).toBe("null");
    expect(spy).not.toHaveBeenCalledWith(expect.objectContaining({ type: "mehamakor-ext:draft-open" }), expect.anything());
    spy.mockRestore();
  });

  // MEH-3611: a live business with no logo takes the profile picture, and only it.
  it("a live business with no logo: announced as live, the picture is offered, nothing else is filled", () => {
    const posted = [];
    const spy = vi.spyOn(window, "postMessage").mockImplementation((data) => posted.push(data));
    window.history.replaceState(null, "", `/admin/producers/${ID_A}/edit${hashOf({ ...IMPORT, photos_key: KEY })}`);
    function Both({ producer }) {
      const t = useTranslations("admin");
      const { logoCandidate, prefill, notice } = useDraftImport({ producer, ready: true, categories, t });
      return (
        <div>
          {notice}
          <pre data-testid="logo">{String(logoCandidate)}</pre>
          <pre data-testid="prefill">{JSON.stringify(prefill)}</pre>
        </div>
      );
    }
    const live = { id: ID_A, status: "approved", name: "חי", phone: "" };
    const tree = (producer) => (
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <Both producer={producer} />
      </NextIntlClientProvider>
    );
    const { rerender } = render(tree({ ...live, logo_url: null }));
    expect(posted).toContainEqual({ type: "mehamakor-ext:draft-open", id: ID_A, name: "חי", instagram: "", live: true });
    answer();
    expect(screen.getByTestId("logo").textContent).toBe(JPEG);
    expect(screen.getByTestId("prefill").textContent).toBe("null");
    expect(screen.getByTestId("extension-draft-banner").textContent).toBe(shown(he.admin.producers.edit.import.logo_only));
    // After «שמרו שינויים» the refetch brings logo_url; the notice keeps saying the logo was added.
    rerender(tree({ ...live, logo_url: "https://res.cloudinary.com/x/logo.jpg" }));
    expect(screen.getByTestId("extension-draft-banner").textContent).toBe(shown(he.admin.producers.edit.import.logo_only));
    spy.mockRestore();
  });
});
