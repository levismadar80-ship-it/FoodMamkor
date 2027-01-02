// @ts-check
/**
 * Module:   /mcp page
 * Purpose:  Public documentation of the read-only MCP server at /api/mcp:
 *           its URL, how to connect Claude / ChatGPT / any MCP client, the
 *           tools, what it shows and never shows, the limits, what a
 *           business can do from its own connected assistant, a contact.
 *           The connector directories (Claude, ChatGPT) need a public
 *           documentation URL that does not depend on the GitHub repo.
 * Does NOT: call the MCP server, or list tools from it at runtime (the list
 *           below is copy; docs/MCP.md is the engineering source).
 * Related:  backend/app/routers/mcp.py, backend/app/services/mcp_protocol.py,
 *           docs/MCP.md, components/mcp/McpGuide.jsx (the two cards).
 * History:  MEH-2109 (creation, 03/12/2026; 11/12: contact → /contact,
 *           addresses wrap only before a "/", components/mcp/ServerUrl;
 *           13/12: rewritten for people first — examples, then tools, the
 *           address inside «connect», transport and limits last;
 *           23/12: Refs MEH-2827, one goal and one assistant at a time, the
 *           long lists in closed rows. All of it stays in the server HTML).
 */
import ChatBubble from "@/components/ui/ChatBubble";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { brandNameFor } from "@/lib/constants";
import { MARKET } from "@/lib/site-region"; // MEH-4443
import { buildLegalPageMetadata } from "@/lib/legal-page-metadata";
import Link from "@/components/ui/Link";
import { surfaceLook } from "@/components/ui/surface-look";
import PageTitle from "@/components/ui/PageTitle";
import DisclosureRow from "@/components/ui/DisclosureRow";
import { AI_ASSISTANTS, CONNECTORS_SCREEN, PREFILL_LINK } from "@/lib/ai-assistants";
import ServerUrl from "@/components/mcp/ServerUrl";
import InstallLinks from "@/components/mcp/InstallLinks";
import McpGuide from "@/components/mcp/McpGuide";
import { MCP_GOAL_SCRIPT } from "@/lib/mcp-goal-inline";
import ContactUsLink from "@/components/ContactUsLink";

const MCP_URL = `https://${MARKET.siteDomain}/api/mcp`;
// The owner server (OAuth): a business connects its own assistant to its account.
const MCP_OWNER_URL = `https://${MARKET.siteDomain}/api/mcp/owner`;
const MCP_CUSTOMER_URL = `https://${MARKET.siteDomain}/api/mcp/customer`;

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildLegalPageMetadata(locale, { namespace: "mcp_docs", path: "/mcp" });
}

// One entry per tool in backend/app/services/mcp_protocol.py TOOLS.
const TOOL_NAMES = [
  "search_businesses",
  "get_business",
  "list_categories",
  "search_events",
  "search_experiences",
  "search_group_buys",
  "search_rescue_bags",
  "search_recipes",
  "get_order_menu",
  "quote_order",
  "get_site_info",
];

const EXAMPLE_KEYS = ["item_1", "item_2", "item_3"];
// «לנהל עסק», in four lines; the full list is BUSINESS_ITEMS.
const MANAGE_AREAS = ["orders", "products", "page", "activity"];

// What a business can ask its connected assistant (services/mcp_owner_tools.py).
const BUSINESS_ITEMS = [
  "orders",
  "ordering",
  "products",
  "new_product",
  "order_times",
  "payment",
  "vacation",
  "page",
  "activities",
  "rescue",
  "recipes",
  "reviews",
  "stats",
];

/** @param {import("react").ReactNode} chunks */
const ltrCode = (chunks) => (
  <code dir="ltr" className={`${surfaceLook("sand", "field", "none")} font-mono text-sm px-1 whitespace-nowrap`}>
    {chunks}
  </code>
);

/** An English UI label inside Hebrew text, kept in one LTR run. @param {import("react").ReactNode} chunks */
const ltrLabel = (chunks) => (
  <bdi dir="ltr" className="font-medium">
    {chunks}
  </bdi>
);

/** @typedef {Awaited<ReturnType<typeof getTranslations>>} T */

/**
 * The copy button's words, for ServerUrl. They are the site's one approved
 * copy-button strings, read from the key that already holds them
 * (messages-hygiene-guard: one string, one key). @param {T} tc
 */
const copyLabels = (tc) => ({ copy: tc("copy"), copied: tc("copied"), copyFailed: tc("copy_failed") });

/** What a person can ask, as chat bubbles. @param {{ tr: T }} props */
const SearchPanel = ({ tr }) => (
  <>
    {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari/VoiceOver drops an unstyled list's role, as in OrderProgress */}
    <ul role="list" className="space-y-2" data-testid="mcp-examples">
      {EXAMPLE_KEYS.map((key) => (
        <ChatBubble as="li" key={key}>
          {tr(`sections.examples.${key}`)}
        </ChatBubble>
      ))}
    </ul>
    <p className="mt-3 text-fg-muted">{tr("sections.examples.no_login")}</p>
  </>
);

/** MEH-2109: customers order through their own assistant. @param {{ tr: T }} props */
const OrderPanel = ({ tr }) => (
  <div data-testid="mcp-customers" className="space-y-3">
    <p>{tr("sections.customers.body")}</p>
    <p className="font-semibold text-text">{tr("sections.customers.confirm")}</p>
    <p className="text-fg-muted">{tr("sections.customers.phone")}</p>
  </div>
);

/** @param {{ tr: T }} props */
const ManagePanel = ({ tr }) => (
  <div data-testid="mcp-business" className="space-y-3">
    <dl className="space-y-3">
      {MANAGE_AREAS.map((area) => (
        <div key={area}>
          <dt className="font-semibold text-text">{tr(`manage.${area}.title`)}</dt>
          <dd className="text-fg-muted">{tr(`manage.${area}.body`)}</dd>
        </div>
      ))}
    </dl>
    <p className="font-semibold text-text">{tr("sections.business.safety")}</p>
    <p className="text-fg-muted">{tr("sections.business.limits")}</p>
    <DisclosureRow look="inline" testId="mcp-business-all" label={tr("manage.all")}>
      <ul className="list-disc ps-6 space-y-2">
        {BUSINESS_ITEMS.map((key) => (
          <li key={key}>{tr(`sections.business.item_${key}`)}</li>
        ))}
      </ul>
    </DisclosureRow>
  </div>
);

/** What each tool does, its name under it for the assistant. @param {{ tr: T }} props */
const ToolList = ({ tr }) => (
  // eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari/VoiceOver drops an unstyled list's role, as in OrderProgress
  <ul role="list" className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2" data-testid="mcp-tools">
    {TOOL_NAMES.map((name) => (
      <li key={name} className="flex flex-col gap-1">
        <span className="text-text">{tr(`sections.tools.item_${name}`)}</span>
        <span className="text-fg-muted [overflow-wrap:anywhere] [&>code]:whitespace-normal">{ltrCode(name)}</span>
      </li>
    ))}
  </ul>
);

/**
 * The steps of each listed assistant (lib/ai-assistants.json, so a new one
 * shows here with the general «custom connector» step). @param {T} tr @param {string} locale
 */
function assistantSteps(tr, locale) {
  /** @param {string} key */
  const text = (key) => tr.rich(`sections.connect.${key}`, { ui: ltrLabel });
  /** @type {Record<string, { before?: import("react").ReactNode, paste: import("react").ReactNode, signedIn?: import("react").ReactNode, openKey?: string, fallback?: import("react").ReactNode }>} */
  const own = {
    Claude: { paste: text("item_claude_prefill"), openKey: "install.add", fallback: text("item_claude_fallback") },
    ChatGPT: { before: text("item_chatgpt_settings"), paste: text("item_chatgpt") },
    Antigravity: { paste: text("item_antigravity"), signedIn: text("item_antigravity_auth") },
  };
  return AI_ASSISTANTS.map((name) => ({
    name,
    href: CONNECTORS_SCREEN[name],
    // Per goal, because each goal has its own address; plain strings, so they
    // cross to the client component.
    prefill: PREFILL_LINK[name] && {
      search: PREFILL_LINK[name](MCP_URL, brandNameFor(locale)),
      order: PREFILL_LINK[name](MCP_CUSTOMER_URL, brandNameFor(locale)),
      manage: PREFILL_LINK[name](MCP_OWNER_URL, brandNameFor(locale)),
    },
    openLabel: tr.rich(own[name]?.openKey ?? "install.open", { name, ui: ltrLabel }),
    ...(own[name] ?? { paste: text("item_custom") }),
  }));
}

/** «אחר»: the editors with an install link (MEH-3200), then any other app.
 * @param {{ tr: T, newWindow: string }} props */
const OtherApp = ({ tr, newWindow }) => (
  <>
    <InstallLinks
      url={MCP_URL}
      className="mb-4"
      labels={{
        cursor: tr.rich("install.cursor", { ui: ltrLabel }),
        vscode: tr.rich("install.vscode", { ui: ltrLabel }),
        note: tr("install.note"),
        newWindow,
      }}
    />
    <p>{tr.rich("sections.connect.item_other", { code: ltrCode })}</p>
  </>
);

/** @param {{ tr: T }} props */
const DetailRows = ({ tr }) => (
  <div className={`${surfaceLook("white", "card")} px-5 md:px-7`}>
    <DisclosureRow className="border-t-0" testId="mcp-tools-row" label={tr("sections.tools.title")}>
      <ToolList tr={tr} />
    </DisclosureRow>
    <DisclosureRow testId="mcp-data-row" label={tr("sections.data.title")}>
      <p>{tr.rich("sections.data.body", { privacy: (chunks) => <Link href="/privacy">{chunks}</Link> })}</p>
    </DisclosureRow>
    <DisclosureRow testId="mcp-technical-row" label={tr("sections.technical.title")}>
      <p className="mb-3">{tr.rich("sections.technical.body", { ui: ltrLabel })}</p>
      <p>{tr("sections.technical.limits")}</p>
    </DisclosureRow>
  </div>
);

export default async function McpDocsPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const tr = await getTranslations({ locale, namespace: "mcp_docs" });
  const labels = copyLabels(await getTranslations({ locale, namespace: "admin.producers.claim" }));
  const newWindow = (await getTranslations({ locale, namespace: "a11y" }))("new_window");
  /** @param {string} url @param {string} testId */
  const address = (url, testId) => ({ url, box: <ServerUrl url={url} testId={testId} copyLabels={labels} /> });
  return (
    <section className="min-h-svh" data-testid="mcp-docs-page">
      <div className="read-lines max-w-3xl mx-auto px-4 pt-8 pb-12 md:py-16 space-y-5">
        <div>
          <PageTitle kind="page" className="mb-3">
            {tr("heading")}
          </PageTitle>
          <p className="text-text/90 leading-relaxed">{tr.rich("sections.about.body", { ui: ltrLabel })}</p>
        </div>
        <script dangerouslySetInnerHTML={{ __html: MCP_GOAL_SCRIPT }} />
        <McpGuide
          labels={{
            goals: { search: tr("goals.search"), order: tr("goals.order"), manage: tr("goals.manage") },
            goalTitle: tr("goals.title"),
            connectTitle: tr("sections.connect.title"),
            other: tr("other_app"),
            copy: tr("sections.connect.copy"),
            newWindow,
          }}
          panels={{ search: <SearchPanel tr={tr} />, order: <OrderPanel tr={tr} />, manage: <ManagePanel tr={tr} /> }}
          addresses={{
            search: address(MCP_URL, "mcp-url"),
            order: address(MCP_CUSTOMER_URL, "mcp-customer-url"),
            manage: address(MCP_OWNER_URL, "mcp-owner-url"),
          }}
          assistants={assistantSteps(tr, locale)}
          otherApp={<OtherApp tr={tr} newWindow={newWindow} />}
          signIn={tr("sections.connect.sign_in")}
        />
        <DetailRows tr={tr} />
        {/* Sapir 11/12: the site's contact form, not a mailto. */}
        <p>
          {tr.rich("sections.contact.body", {
            link: (chunks) => (
              <ContactUsLink data-testid="mcp-contact-link" className="inline-flex items-center min-h-touch">{chunks}</ContactUsLink>
            ),
          })}
        </p>
      </div>
    </section>
  );
}
