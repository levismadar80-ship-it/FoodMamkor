/**
 * The decisions of screen-states.mjs: which screens a PR touches, which pictures
 * reach the paid reader, and what the PR comment says about the rest. Drawing
 * needs two builds and a server, so the capture itself is proven in the workflow.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SCREENS, answerOnce, changedRows, decide, report, sameLooking, touched } from "../screen-states.mjs";

const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
const shot = (name, over = {}) => ({ name, width: 390, head: null, base: null, compared: true, diff: true, digest: name, ...over });
const results = (list, cap) => decide(list, cap).map((s) => s.result);

test("only a picture that changed is read", () => {
  assert.deepEqual(results([shot("a", { diff: false }), shot("b")]), ["same", "read"]);
});

test("the cap holds, and what is past it is named", () => {
  const list = decide(Array.from({ length: 14 }, (_, i) => shot(`s${i}`)));
  assert.equal(list.filter((s) => s.result === "read").length, 12);
  assert.match(report(list, { compared: true }), /ולא נקראו, מעבר ל-12: s12 390, s13 390/);
});

test("the same change in two states is read once", () => {
  const list = decide([shot("a", { digest: "x" }), shot("b", { digest: "x" }), shot("c")]);
  assert.deepEqual(list.map((s) => s.result), ["read", "like", "read"]);
  assert.match(report(list, { compared: true }), /השתנו 3, הקורא קיבל 2[^]*כמו בתמונה שנקראה: b 390/);
});

test("a state that only the PR's build fails to open is broken; one both fail is not checked", () => {
  const list = decide([shot("a", { head: "timeout", diff: false }), shot("b", { head: "timeout", base: "timeout", diff: false })]);
  assert.deepEqual(list.map((s) => s.result), ["broken", "stale"]);
  assert.match(report(list, { compared: true }), /לא נבדקו, כי לא נפתחו גם בלי השינוי או שהשרת לא ענה: b 390/);
});

test("a state that opens only since the PR is read", () => {
  assert.deepEqual(results([shot("a", { base: "timeout" })]), ["read"]);
});

test("with nothing to compare with, nobody is paid to read and the comment says so", () => {
  const list = decide([shot("a", { compared: false })]);
  assert.equal(list[0].result, "uncompared");
  assert.match(report(list, { compared: false }), /לא נבדקו/);
});

test("a state that does not open is named even when there is nothing to compare with", () => {
  const list = decide([shot("a", { compared: false, head: "timeout" })]);
  assert.match(report(list, { compared: false }), /לא נפתחו בגרסה של ה-PR, ולא ידוע אם נפתחו לפניו: a 390/);
});

test("a state whose answer the server did not give is not checked, and not blamed on the PR", () => {
  assert.deepEqual(results([shot("a", { head: "HTTP 502", unserved: true, diff: false }), shot("b", { base: "HTTP 502", unserved: true })]), ["stale", "stale"]);
});

test("one answer serves both builds; a failed one is asked again", async () => {
  const script = [{ status: 502 }, { status: 200 }];
  let asked = 0;
  const answer = answerOnce(async () => script[asked++] ?? Promise.reject(new Error("a third request")));
  assert.equal((await answer("/x")).status, 502);
  assert.equal((await answer("/x")).status, 200);
  assert.equal((await answer("/x")).status, 200);
  assert.equal(asked, 2);
  let thrown = 0;
  const broken = answerOnce(async () => { thrown++; throw new Error("reset"); });
  await assert.rejects(broken("/y"));
  await assert.rejects(broken("/y"));
  assert.equal(thrown, 2);
});

/** A picture 10 wide, one colour per row. */
const picture = (...rows) => ({ w: 10, h: rows.length, d: rows.flatMap((c) => Array.from({ length: 10 }, () => [...c, 255]).flat()) });
const [white, cream, ink] = [[255, 255, 255], [245, 240, 232], [20, 20, 20]];

test("cream that turned white is a change, a trace of smoothing is not", () => {
  const before = picture(ink, cream, cream, cream, ink);
  assert.deepEqual(changedRows(picture(ink, white, white, white, ink), before, 8), { top: 1, bottom: 4, removed: 0 });
  assert.equal(changedRows(picture(ink, [246, 243, 236], [246, 243, 236], [246, 243, 236], ink), before, 8), null);
});

test("a new row marks itself, not everything it pushed down", () => {
  assert.deepEqual(changedRows(picture(ink, white, cream, ink), picture(ink, cream, ink), 8), { top: 1, bottom: 2, removed: 0 });
});

test("a row that was taken out is a change with no rows of its own", () => {
  assert.deepEqual(changedRows(picture(ink, cream), picture(ink, white, cream), 8), { top: 1, bottom: 1, removed: 1 });
});

test("a state the time ran out for is named", () => {
  const list = decide([shot("a", { late: true, diff: false }), shot("b")]);
  assert.deepEqual(list.map((s) => s.result), ["late", "read"]);
  assert.match(report(list, { compared: true }), /לא נבדקו, כי נגמר הזמן: a 390/);
});

test("when no state was checked the first line says so, not «0 changed»", () => {
  const list = decide([{ name: "a", width: 390, compared: true, late: true }, { name: "b", width: 390, compared: true, unserved: true }]);
  assert.match(report(list, { compared: true }), /^\*\*מצבי מסך: לא נבדקו\.\*\*/);
});

test("states that come out as one picture are named: their setup may have stopped working", () => {
  assert.deepEqual(sameLooking([shot("a", { whole: "1" }), shot("b", { whole: "1" }), shot("b", { whole: "1", width: 1280 })]), ["a = b (390)"]);
});

test("a PR touches a screen through a component, a helper, a style or a text it shows", () => {
  const repo = mkdtempSync(path.join(tmpdir(), "states-"));
  const put = (f, text) => {
    mkdirSync(path.dirname(path.join(repo, f)), { recursive: true });
    writeFileSync(path.join(repo, f), text);
  };
  const page = "frontend/app/[locale]/desk/page.js";
  put(page, 'import Card from "@/components/Card";');
  put("frontend/components/Card.jsx", 'import { x } from "../lib/x"; t("desk.title");');
  put("frontend/lib/x.js", "export const x = 1;");
  put("frontend/components/Other.jsx", 't("other.title");');
  put("frontend/messages/he.json", JSON.stringify({ desk: { title: "new" }, other: { title: "same" } }));
  const screens = { desk: { route: "/desk", entries: [page] } };
  const hit = (changed, more = {}) => touched({ repo, changed: [changed], screens, ...more }).join();
  assert.equal(hit("frontend/lib/x.js"), "desk");
  assert.equal(hit("frontend/components/Other.jsx"), "");
  assert.equal(hit("frontend/tailwind.config.js"), "desk");
  assert.equal(hit("backend/app/main.py"), "");
  assert.equal(hit("backend/app/main.py", { pages: ["/desk"] }), "desk");
  const text = "frontend/messages/he.json";
  assert.equal(hit(text, { baseMessages: JSON.stringify({ desk: { title: "old" }, other: { title: "same" } }) }), "desk");
  assert.equal(hit(text, { baseMessages: JSON.stringify({ desk: { title: "new" }, other: { title: "old" } }) }), "");
  assert.equal(hit(text), "desk");
});

test("every screen in the list still exists in this repo", () => {
  for (const [name, screen] of Object.entries(SCREENS)) {
    for (const f of screen.entries) readFileSync(path.join(repoRoot, f));
    assert.deepEqual(touched({ repo: repoRoot, changed: [screen.entries[0]] }), [name]);
  }
});

test("a state goes into the server's answers and leaves the others alone", () => {
  const { patch, states } = SCREENS["owner-home"];
  assert.equal(patch("/producers/me", { status: "approved", name: "x" }, states.rejected).status, "rejected");
  assert.equal(patch("/producers/me/dashboard", { producer: { status: "approved" } }, states.inactive).producer.status, "inactive");
  assert.equal(patch("/auth/me", { id: 1 }, states.rejected).producer_status, "rejected");
  assert.deepEqual(patch("/events", { a: 1 }, states.rejected), { a: 1 });
});
