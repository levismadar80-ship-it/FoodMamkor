/**
 * MEH-2233 — the root client provider ships a trimmed catalog.
 *
 * lib/client-messages.js leaves `admin` / `dashboard` (route-scoped) and a few
 * getTranslations-only namespaces out of every page's payload. A client
 * component that reads one of them where nobody re-provides it renders the raw
 * key, and no other test notices. This walks the source and fails when:
 *   - a client file outside the re-providing routes reads a route-scoped
 *     namespace and is reachable from a file outside those routes;
 *   - any client file reads a server-only namespace;
 *   - the sign-up form reads an admin key beyond the subtree it is given.
 * LIMIT: the scan reads literal namespaces only — `useTranslations("ns…")`, or
 * `t("ns.…")` under a bare `useTranslations()`. A computed namespace or key
 * is invisible to it; the last case below fails on any non-literal
 * `useTranslations(` argument so one cannot slip in unseen.
 * DISCRIMINATION: add useTranslations("dashboard.producer.draft") to
 * components/Header.jsx, or import DraftSubmitBanner from a public page, or
 * useTranslations("guides") anywhere — each turns this red.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider, useTimeZone, useTranslations } from "next-intl";
import MergeMessagesProvider from "@/components/i18n/MergeMessagesProvider";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import he from "../messages/he.json";
import en from "../messages/en.json";
import {
  CORE_NAMESPACES,
  CORE_SUBTREES,
  ROUTE_SCOPED_NAMESPACES,
  SERVER_ONLY_NAMESPACES,
  rootClientMessages,
  registerProducerMessages,
  routeScopedMessages,
} from "@/lib/client-messages";

const ROOT = path.resolve(__dirname, "..");
const REPROVIDED = ["app/[locale]/admin/", "app/[locale]/producer/dashboard/", "app/[locale]/register/producer/"];
const SIGNUP_FORM = "app/[locale]/register/producer/RegisterProducerClient.jsx";
const SIGNUP_STEPS = "app/[locale]/register/producer/steps/";

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(js|jsx|ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

const files = ["app", "components", "lib", "hooks"].flatMap((d) => walk(path.join(ROOT, d)));
const rel = (f) => path.relative(ROOT, f).split(path.sep).join("/");
const src = new Map(files.map((f) => [f, readFileSync(f, "utf8")]));

/** Top-level namespaces a client file reads: scoped hooks, plus `t("ns.…")` under a root-scoped hook. */
function clientNamespaces(s) {
  if (!s.includes("useTranslations")) return [];
  const found = [...s.matchAll(/useTranslations\(\s*["'`]([a-z0-9_]+)[."'`]/g)].map((m) => m[1]);
  if (/useTranslations\(\s*\)/.test(s)) {
    found.push(...[...s.matchAll(/\bt\(\s*["'`]([a-z0-9_]+)\./g)].map((m) => m[1]));
  }
  return found;
}

function resolveImport(from, spec) {
  let base;
  if (spec.startsWith("@/")) base = path.join(ROOT, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  else return null;
  for (const cand of [base, ...[".js", ".jsx", ".ts", ".tsx"].map((e) => base + e), path.join(base, "index.js")]) {
    if (src.has(cand)) return cand;
  }
  return null;
}

const importers = new Map();
for (const [f, s] of src) {
  for (const m of s.matchAll(/(?:from\s+|import\(\s*)["']([^"']+)["']/g)) {
    const target = resolveImport(f, m[1]);
    if (target) importers.set(target, [...(importers.get(target) ?? []), f]);
  }
}

const inReprovided = (f) => REPROVIDED.some((p) => rel(f).startsWith(p));

describe("root client messages (MEH-2233)", () => {
  it("every omitted namespace exists in both catalogs (the list is not stale)", () => {
    for (const ns of [...ROUTE_SCOPED_NAMESPACES, ...SERVER_ONLY_NAMESPACES]) {
      expect(he, ns).toHaveProperty(ns);
      expect(en, ns).toHaveProperty(ns);
    }
  });

  it("the route extras never shadow a root namespace (the merge is shallow)", () => {
    // MEH-4519: except a partly-shipped core namespace, which the full
    // catalog replaces whole on purpose.
    const root = Object.keys(rootClientMessages(he)).filter((ns) => !(ns in CORE_SUBTREES));
    expect(Object.keys(routeScopedMessages(he)).filter((ns) => root.includes(ns))).toEqual([]);
  });

  it("a partly-shipped core namespace carries exactly its listed subtrees (MEH-4519)", () => {
    for (const catalog of [he, en]) {
      const root = rootClientMessages(catalog);
      for (const [ns, paths] of Object.entries(CORE_SUBTREES)) {
        const leaves = (tree, at = []) =>
          Object.entries(tree).flatMap(([k, v]) =>
            v && typeof v === "object" && !paths.includes([...at, k].join(".")) ? leaves(v, [...at, k]) : [[...at, k].join(".")],
          );
        expect(leaves(root[ns]).sort(), ns).toEqual([...paths].sort());
        for (const p of paths) {
          const get = (t) => p.split(".").reduce((o, k) => o?.[k], t);
          expect(get(root[ns]), `${ns}.${p}`).toEqual(get(catalog[ns]));
        }
      }
    }
  });

  // MEH-4088: the root set is CORE_NAMESPACES and nothing else; each route
  // adds its own (RouteMessagesScope.test.jsx holds those).
  it("the root set is exactly the core namespaces, and drops every omitted one", () => {
    const omitted = [...ROUTE_SCOPED_NAMESPACES, ...SERVER_ONLY_NAMESPACES];
    for (const catalog of [he, en]) {
      const kept = Object.keys(rootClientMessages(catalog));
      expect(kept.filter((ns) => omitted.includes(ns))).toEqual([]);
      expect([...kept].sort()).toEqual([...CORE_NAMESPACES].sort());
    }
  });

  it("no client file reads a server-only namespace", () => {
    const offenders = [...src]
      .filter(([, s]) => clientNamespaces(s).some((ns) => SERVER_ONLY_NAMESPACES.includes(ns)))
      .map(([f]) => rel(f));
    expect(offenders).toEqual([]);
  });

  it("route-scoped namespaces are only read where a route re-provides them", () => {
    const readers = [...src]
      .filter(([f, s]) => !inReprovided(f) && clientNamespaces(s).some((ns) => ROUTE_SCOPED_NAMESPACES.includes(ns)))
      .map(([f]) => f);
    // Control: the walk must actually see the shared components that read `dashboard`.
    expect(readers.map(rel)).toContain("components/producer/DraftSubmitBanner.jsx");

    const leaks = [];
    const seen = new Set();
    const visit = (f, chain) => {
      if (seen.has(f)) return;
      seen.add(f);
      for (const imp of importers.get(f) ?? []) {
        if (inReprovided(imp)) continue;
        if (rel(imp).startsWith("app/") && /\/(page|layout)\.(js|jsx)$/.test(rel(imp))) {
          leaks.push([...chain, rel(imp)].join(" ← "));
        } else visit(imp, [...chain, rel(imp)]);
      }
    };
    for (const f of readers) visit(f, [rel(f)]);
    expect(leaks).toEqual([]);
  });

  // MEH-2640: this used to assert the sign-up form reads SOME admin subtree
  // (`keys.length > 0`) and that everything it reads sits under
  // admin.producers.form.fields.*. Those seven strings were all inside the
  // delivery-axis block, and that block is gone — step 2 asks one question in
  // its own words now. The assertion flips: a consumer-facing registration
  // form should read NOTHING from the admin namespace, and the strongest
  // version of this test is the one that says so.
  it("the producer sign-up form reads NO admin string at all", () => {
    // MEH-3294: the form is the main file plus its step files.
    const s = [...src]
      .filter(([f]) => f === path.join(ROOT, SIGNUP_FORM) || f.startsWith(path.join(ROOT, SIGNUP_STEPS)))
      .map(([, text]) => text)
      .join("\n");
    expect(s).toContain("producer-account-email");
    const keys = [...s.matchAll(/\bt\(\s*["'`](admin\.[a-z_.]+)["'`]/g)].map((m) => m[1]);
    expect(keys, `the register flow is borrowing admin copy again: ${keys.join(", ")}`).toEqual([]);
  });

  it("the shallow route merge still never shadows a root namespace", () => {
    // Kept from the case above — it was asserting two unrelated things, and
    // this half is about the provider, not about admin copy.
    for (const catalog of [he, en]) {
      const given = registerProducerMessages(catalog);
      const root = Object.keys(rootClientMessages(catalog));
      expect(Object.keys(given).filter((ns) => root.includes(ns))).toEqual([]);
    }
  });

  it("the re-providing routes wrap their shells in the full-catalog provider", () => {
    for (const p of ["app/[locale]/admin/layout.js", "app/[locale]/producer/dashboard/layout.js"]) {
      const s = readFileSync(path.join(ROOT, p), "utf8");
      expect(s, p).toMatch(/<RouteMessagesProvider>/);
      expect(s, p).not.toMatch(/["']use client["']/);
    }
    expect(existsSync(path.join(ROOT, "app/[locale]/register/producer/page.js"))).toBe(true);
    expect(readFileSync(path.join(ROOT, "app/[locale]/register/producer/page.js"), "utf8")).toMatch(
      /<RouteMessagesProvider pick=\{registerProducerMessages\}>/,
    );
  });

  // use-intl's nested provider REPLACES its parent's messages; the route
  // provider must merge, or every root key goes blank inside /admin.
  it("a route's extra namespaces merge over the root set instead of replacing it", () => {
    function Probe() {
      const t = useTranslations();
      return <p>{t("root_ns.hello")} | {t("dashboard.title")}</p>;
    }
    render(
      <NextIntlClientProvider locale="he" messages={{ root_ns: { hello: "שלום" } }} onError={() => {}}>
        <MergeMessagesProvider messages={{ dashboard: { title: "לוח" } }}>
          <Probe />
        </MergeMessagesProvider>
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("שלום | לוח")).toBeTruthy();
  });

  it("the merge provider keeps the parent's time zone (only messages are replaced)", () => {
    function Probe() {
      return <p>{useTimeZone()}</p>;
    }
    render(
      <NextIntlClientProvider locale="he" timeZone="Asia/Jerusalem" messages={{}} onError={() => {}}>
        <MergeMessagesProvider messages={{ dashboard: {} }}>
          <Probe />
        </MergeMessagesProvider>
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("Asia/Jerusalem")).toBeTruthy();
  });

  it("every useTranslations() argument is a literal (the scan can see it)", () => {
    const dynamic = [...src]
      .flatMap(([f, s]) => [...s.matchAll(/useTranslations\(\s*([^)\s][^)]*)\)/g)].map((m) => [rel(f), m[1]]))
      .filter(([, arg]) => !/^["'][A-Za-z0-9_.]*["'],?$/.test(arg.trim()))
      .map(([f, arg]) => `${f}: ${arg}`);
    expect(dynamic).toEqual([]);
  });

  it("the merge provider keeps the parent's missing-key handling (onError, fallback)", () => {
    const onError = vi.fn();
    function Probe() {
      return <p>{useTranslations()("nowhere.key")}</p>;
    }
    render(
      <NextIntlClientProvider
        locale="he"
        messages={{}}
        onError={onError}
        getMessageFallback={({ key }) => `fallback:${key}`}
      >
        <MergeMessagesProvider messages={{ dashboard: {} }}>
          <Probe />
        </MergeMessagesProvider>
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("fallback:nowhere.key")).toBeTruthy();
    expect(onError).toHaveBeenCalled();
  });
});
