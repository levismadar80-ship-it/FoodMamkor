/**
 * MEH-251 — errorMessage() mapper contract.
 * MEH-848 — copy moved to i18n; errorMessage(err, t) takes an `error`-scoped
 * translator. The stub `t` returns the key path so each test asserts WHICH
 * message key the mapper selects for a given error shape.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { errorMessage, fieldRefusal, showErrorToast, detailToMessage } from "../lib/errors";
import { showToast } from "../lib/toast";

// MEH-685: methods-only toast object.
vi.mock("../lib/toast", () => ({
  showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

// Stand-in for useTranslations("error") — identity over the key path.
const t = (key) => key;

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("errorMessage", () => {
  it("maps offline when navigator.onLine is false", () => {
    vi.stubGlobal("navigator", { onLine: false });
    expect(errorMessage({ message: "Network Error" }, t)).toBe("mapper.offline");
  });

  it("maps timeout for ECONNABORTED", () => {
    vi.stubGlobal("navigator", { onLine: true });
    expect(errorMessage({ code: "ECONNABORTED" }, t)).toBe("mapper.timeout");
  });

  it("maps network for a responseless error", () => {
    vi.stubGlobal("navigator", { onLine: true });
    expect(errorMessage({ message: "boom" }, t)).toBe("mapper.network");
  });

  it("maps rate_limited on 429", () => {
    expect(errorMessage({ response: { status: 429, data: {} } }, t)).toBe("mapper.rate_limited");
  });

  it("maps unauthorized on 401", () => {
    expect(errorMessage({ response: { status: 401, data: {} } }, t)).toBe("mapper.unauthorized");
  });

  it("maps server on 500", () => {
    expect(errorMessage({ response: { status: 500, data: {} } }, t)).toBe("mapper.server");
  });

  it("prefers server-side detail on 400", () => {
    const msg = errorMessage(
      { response: { status: 400, data: { detail: "הסיסמה קצרה מדי" } } },
      t,
    );
    expect(msg).toBe("הסיסמה קצרה מדי");
  });

  it("maps bad_request on 400 without detail", () => {
    expect(errorMessage({ response: { status: 400, data: {} } }, t)).toBe("mapper.bad_request");
  });

  it("falls back to generic for an unmapped status", () => {
    expect(errorMessage({ response: { status: 418, data: {} } }, t)).toBe("generic");
  });

  it("never returns empty or undefined", () => {
    expect(errorMessage({}, t)).toBeTruthy();
    expect(errorMessage(null, t)).toBeTruthy();
    expect(errorMessage(new Error("boom"), t)).toBeTruthy();
  });

  it("a refusal by the browser itself is not a server that did not answer (MEH-4804)", () => {
    expect(errorMessage(new DOMException("no", "NotAllowedError"), t)).toBe("generic");
  });
});

describe("detailToMessage (MEH-957) — FastAPI detail → display string", () => {
  it("returns a string detail as-is (400/409 HTTPException shape)", () => {
    expect(detailToMessage("הסיסמה קצרה מדי")).toBe("הסיסמה קצרה מדי");
  });

  it("returns null for an empty string", () => {
    expect(detailToMessage("")).toBeNull();
  });

  it("extracts msg from a single-item 422 array", () => {
    const detail = [
      { type: "value_error", loc: ["body", "address"], msg: "כתובת לא תקינה" },
    ];
    expect(detailToMessage(detail)).toBe("כתובת לא תקינה");
  });

  it("strips the Pydantic 'Value error, ' prefix", () => {
    const detail = [
      { type: "value_error", msg: "Value error, שדה זה חייב להכיל לפחות 3 תווים" },
    ];
    expect(detailToMessage(detail)).toBe("שדה זה חייב להכיל לפחות 3 תווים");
  });

  it("joins multiple 422 items with ' · '", () => {
    const detail = [
      { msg: "Value error, שגיאה אחת" },
      { msg: "שגיאה שתיים" },
    ];
    expect(detailToMessage(detail)).toBe("שגיאה אחת · שגיאה שתיים");
  });

  it("drops items without a string msg, keeps the rest", () => {
    const detail = [{ loc: ["body"] }, { msg: "תקין" }, { msg: 42 }];
    expect(detailToMessage(detail)).toBe("תקין");
  });

  it("returns null for an empty array", () => {
    expect(detailToMessage([])).toBeNull();
  });

  it("returns null for an array with no usable msgs", () => {
    expect(detailToMessage([{ loc: ["body"] }, { msg: null }])).toBeNull();
  });

  it("returns null for object / undefined / null shapes", () => {
    expect(detailToMessage({ msg: "x" })).toBeNull();
    expect(detailToMessage(undefined)).toBeNull();
    expect(detailToMessage(null)).toBeNull();
  });
});

describe("showErrorToast — semantic dispatch (MEH-685)", () => {
  it("routes a known type to that toast method", () => {
    showErrorToast({ response: { status: 500, data: {} } }, t, "error");
    expect(showToast.error).toHaveBeenCalledWith("mapper.server");
  });

  it("defaults to error when no type is passed", () => {
    showErrorToast({ response: { status: 429, data: {} } }, t);
    expect(showToast.error).toHaveBeenCalledWith("mapper.rate_limited");
  });

  it("falls back to info for an unexpected type (no crash)", () => {
    expect(() =>
      showErrorToast({ response: { status: 500, data: {} } }, t, "warning"),
    ).not.toThrow();
    expect(showToast.info).toHaveBeenCalledWith(expect.any(String));
  });
});

describe("a sign-in that is over (MEH-4467)", () => {
  // The words of backend/app/auth.py; its test for a bad token holds them there.
  it.each(["אסימון לא תקין", "Not authenticated"])("«%s» is never shown, the page says its own line", (detail) => {
    expect(detailToMessage(detail)).toBeNull();
  });
  it("a refusal written for people still shows", () => {
    expect(detailToMessage("ההזמנה כבר בוטלה")).toBe("ההזמנה כבר בוטלה");
  });
});

describe("fieldRefusal: the server's sentence about a field it refused", () => {
  const said = "השם צריך לכלול לפחות 3 אותיות";
  const refused = (item, status = 422) => ({ response: { status, data: { detail: [{ type: "value_error", msg: said, ...item }] } } });
  afterEach(() => { document.documentElement.lang = ""; });

  // A sentence with no code exists in Hebrew only: on the English site the form says its own line.
  it.each([["he", said], ["en", null]])("a Hebrew sentence with no code, on the %s site: %s", (lang, shown) => {
    document.documentElement.lang = lang;
    expect(fieldRefusal(refused())).toBe(shown);
  });

  it("another failure is not a refused field", () => {
    document.documentElement.lang = "he";
    expect(fieldRefusal(refused({}, 500))).toBeNull();
  });
});
