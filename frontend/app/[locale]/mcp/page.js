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
 *           docs/MCP.md, components/legal/LegalPage.jsx (the shell).
 * History:  MEH-2109 (creation, 03/12/2026).
 */
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Envelope } from "@phosphor-icons/react/ssr";
import { CONTACT_EMAIL } from "@/lib/env.client";
import { MARKET } from "@/lib/site-region"; // MEH-4443
import LegalPage from "@/components/legal/LegalPage";
import { buildLegalPageMetadata } from "@/lib/legal-page-metadata";
import Link from "@/components/ui/Link";

// @next-codemod-ignore Cache Components adoption: same opt-out as the legal pages.
export const instant = false;

const MCP_URL = `https://${MARKET.siteDomain}/api/mcp`;
// The owner server (OAuth): a business connects its own assistant to its account.
const MCP_OWNER_URL = `https://${MARKET.siteDomain}/api/mcp/owner`;
const MCP_CUSTOMER_URL = `https://${MARKET.siteDomain}/api/mcp/customer`;

// A signed-in server's address, in a box that selects whole on tap.
function ServerUrl({ url, testId }) {
  return (
    <p
      dir="ltr"
      className="font-mono text-sm sm:text-base bg-background-alt border border-border rounded-md px-4 py-3 break-all select-all"
      data-testid={testId}
    >
      {url}
    </p>
  );
}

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
];

const CLIENT_KEYS = ["claude", "chatgpt", "perplexity_gemini", "other"];

// What a business can ask its connected assistant (services/mcp_owner_tools.py).
const BUSINESS_ITEMS = ["orders", "products", "new_product", "order_times", "payment", "vacation"];

/** @param {import("react").ReactNode} chunks */
const ltrCode = (chunks) => (
  <code dir="ltr" className="font-mono text-sm bg-background-alt rounded px-1 whitespace-nowrap">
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
/** @type {{ id: string, renderBody: (tr: T) => import("react").ReactNode }[]} */
const SECTIONS = [
  { id: "about", renderBody: (tr) => tr.rich("sections.about.body", { ui: ltrLabel }) },
  {
    id: "address",
    renderBody: (tr) => (
      <>
        <p
          dir="ltr"
          className="font-mono text-sm sm:text-base bg-background-alt border border-border rounded-md px-4 py-3 mb-3 break-all select-all"
          data-testid="mcp-url"
        >
          {MCP_URL}
        </p>
        <p>{tr.rich("sections.address.body", { ui: ltrLabel })}</p>
      </>
    ),
  },
  {
    id: "connect",
    renderBody: (tr) => (
      <ul className="list-disc ps-6 space-y-2">
        {CLIENT_KEYS.map((key) => (
          <li key={key}>{tr.rich(`sections.connect.item_${key}`, { code: ltrCode, ui: ltrLabel })}</li>
        ))}
      </ul>
    ),
  },
  {
    id: "tools",
    renderBody: (tr) => (
      <>
        <p className="mb-3">{tr("sections.tools.intro")}</p>
        {/* Design pass 3 (10/12): what the tool does first (that is what a
            reader looks for), its name under it for the assistant; two
            columns from sm. At 390 two columns would wrap every line. */}
        {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari/VoiceOver drops an unstyled list's role, as in OrderProgress */}
        <ul role="list" className="grid gap-x-6 sm:grid-cols-2" data-testid="mcp-tools">
          {TOOL_NAMES.map((name, i) => (
            <li
              key={name}
              // A line under every row but the last one; in two columns, also
              // none under the other cell of the last row.
              className={`flex flex-col gap-1 py-3 border-border ${
                i === TOOL_NAMES.length - 1
                  ? ""
                  : i === TOOL_NAMES.length - 2 && TOOL_NAMES.length % 2 === 0
                    ? "border-b sm:border-b-0"
                    : "border-b"
              }`}
            >
              <span className="text-text">{tr(`sections.tools.item_${name}`)}</span>
              <span className="text-fg-muted">{ltrCode(name)}</span>
            </li>
          ))}
        </ul>
      </>
    ),
  },
  {
    id: "data",
    renderBody: (tr) =>
      tr.rich("sections.data.body", {
        privacy: (chunks) => <Link href="/privacy">{chunks}</Link>,
      }),
  },
  { id: "limits", renderBody: (tr) => tr("sections.limits.body") },
  {
    // MEH-2109: customers order through their own assistant (customer MCP).
    id: "customers",
    renderBody: (tr) => (
      <div data-testid="mcp-customers">
        <p className="mb-2">{tr("sections.customers.body")}</p>
        <ServerUrl url={MCP_CUSTOMER_URL} testId="mcp-customer-url" />
      </div>
    ),
  },
  {
    id: "business",
    renderBody: (tr) => (
      <div data-testid="mcp-business">
        <p className="mb-3">{tr.rich("sections.business.intro", { ui: ltrLabel })}</p>
        <ul className="list-disc ps-6 space-y-2 mb-3">
          {BUSINESS_ITEMS.map((key) => (
            <li key={key}>{tr(`sections.business.item_${key}`)}</li>
          ))}
        </ul>
        <p className="mb-3">{tr("sections.business.safety")}</p>
        <p className="mb-2">{tr.rich("sections.business.connect", { ui: ltrLabel })}</p>
        <ServerUrl url={MCP_OWNER_URL} testId="mcp-owner-url" />
      </div>
    ),
  },
  {
    id: "contact",
    renderBody: (tr) => (
      <>
        {tr("sections.contact.body")}
        <br />
        <Envelope size={16} className="inline align-[-2px] text-primary" aria-hidden="true" />{" "}
        {/* whitespace-nowrap, not break-all: break-all splits the address mid-word on a phone. */}
        <Link href={`mailto:${CONTACT_EMAIL}`} className="whitespace-nowrap" dir="ltr">
          {CONTACT_EMAIL}
        </Link>
      </>
    ),
  },
];

export default async function McpDocsPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const tr = await getTranslations({ locale, namespace: "mcp_docs" });
  return (
    <LegalPage
      testId="mcp-docs-page"
      heading={tr("heading")}
      dateLines={[tr("date_label")]}
      sections={SECTIONS.map((section) => ({
        id: section.id,
        title: tr(`sections.${section.id}.title`),
        body: section.renderBody(tr),
      }))}
    />
  );
}
