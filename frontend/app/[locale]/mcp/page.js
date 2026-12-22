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
 * History:  MEH-2109 (creation, 03/12/2026; 11/12: contact → /contact,
 *           addresses wrap only before a "/", components/mcp/ServerUrl;
 *           13/12: rewritten for people first — examples, then tools, the
 *           address inside «connect», transport and limits last).
 */
import { getTranslations, setRequestLocale } from "next-intl/server";
import { MARKET } from "@/lib/site-region"; // MEH-4443
import LegalPage from "@/components/legal/LegalPage";
import { buildLegalPageMetadata } from "@/lib/legal-page-metadata";
import Link from "@/components/ui/Link";
import { formatAiAssistants, assistantsWithScreen } from "@/lib/ai-assistants";
import ServerUrl from "@/components/mcp/ServerUrl";
import InstallLinks from "@/components/mcp/InstallLinks";

// @next-codemod-ignore Cache Components adoption: same opt-out as the legal pages.
export const instant = false;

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
];

const CLIENT_KEYS = ["claude", "chatgpt", "perplexity_gemini", "other"];
const EXAMPLE_KEYS = ["item_1", "item_2", "item_3"];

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

/**
 * The copy button's words, for ServerUrl. They are the site's one approved
 * copy-button strings, read from the key that already holds them
 * (messages-hygiene-guard: one string, one key). @param {T} tc
 */
const copyLabels = (tc) => ({ copy: tc("copy"), copied: tc("copied"), copyFailed: tc("copy_failed") });
/** @type {{ id: string, renderBody: (tr: T, labels: ReturnType<typeof copyLabels>, newWindow: string) => import("react").ReactNode }[]} */
const SECTIONS = [
  { id: "about", renderBody: (tr) => tr.rich("sections.about.body", { ui: ltrLabel }) },
  {
    // Sapir 12/12: the page opens with what a person can ask, not with the
    // protocol; the address, transport and limits went to «פרטים טכניים».
    id: "examples",
    renderBody: (tr) => (
      <ul className="list-disc ps-6 space-y-2" data-testid="mcp-examples">
        {EXAMPLE_KEYS.map((key) => (
          <li key={key}>{tr(`sections.examples.${key}`)}</li>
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
    // The connect steps say «מדביקים את הכתובת», so the address is right here.
    id: "connect",
    renderBody: (tr, labels, newWindow) => (
      <>
        <ServerUrl url={MCP_URL} testId="mcp-url" copyLabels={labels} className="mb-3" />
        {/* MEH-3200: the editors that publish an install link get one tap;
            the rest paste the address (the list under it). */}
        <InstallLinks
          url={MCP_URL}
          className="mb-4"
          labels={{
            title: tr("install.title"),
            cursor: tr.rich("install.cursor", { ui: ltrLabel }),
            vscode: tr.rich("install.vscode", { ui: ltrLabel }),
            note: tr("install.note"),
            open: Object.fromEntries(
              assistantsWithScreen().map((a) => [a.name, tr.rich("install.open", { name: a.name, ui: ltrLabel })]),
            ),
            chatNote: tr("install.chat_note"),
            newWindow,
          }}
        />
        <ul className="list-disc ps-6 space-y-2">
          {CLIENT_KEYS.map((key) => (
            <li key={key}>{tr.rich(`sections.connect.item_${key}`, { code: ltrCode, ui: ltrLabel })}</li>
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
  {
    // MEH-2109: customers order through their own assistant (customer MCP).
    id: "customers",
    renderBody: (tr, labels) => (
      <div data-testid="mcp-customers">
        <p className="mb-2">{tr("sections.customers.body")}</p>
        <ServerUrl url={MCP_CUSTOMER_URL} testId="mcp-customer-url" copyLabels={labels} />
      </div>
    ),
  },
  {
    id: "business",
    renderBody: (tr, labels) => (
      <div data-testid="mcp-business">
        <p className="mb-3">{tr.rich("sections.business.intro", { ui: ltrLabel })}</p>
        <ul className="list-disc ps-6 space-y-2 mb-3">
          {BUSINESS_ITEMS.map((key) => (
            <li key={key}>{tr(`sections.business.item_${key}`)}</li>
          ))}
        </ul>
        <p className="mb-3">{tr("sections.business.safety")}</p>
        <p className="mb-2">{tr.rich("sections.business.connect", { ui: ltrLabel })}</p>
        <ServerUrl url={MCP_OWNER_URL} testId="mcp-owner-url" copyLabels={labels} />
      </div>
    ),
  },
  {
    id: "contact",
    // Sapir 11/12: the site's contact form, not a mailto (it also shows the
    // address, for whoever wants to write by mail).
    renderBody: (tr) =>
      tr.rich("sections.contact.body", {
        link: (chunks) => (
          <Link href="/contact" data-testid="mcp-contact-link">
            {chunks}
          </Link>
        ),
      }),
  },
  {
    id: "technical",
    renderBody: (tr) => (
      <>
        <p className="mb-3">{tr.rich("sections.technical.body", { ui: ltrLabel })}</p>
        <p>{tr("sections.technical.limits")}</p>
      </>
    ),
  },
];

export default async function McpDocsPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const tr = await getTranslations({ locale, namespace: "mcp_docs" });
  const labels = copyLabels(await getTranslations({ locale, namespace: "admin.producers.claim" }));
  const newWindow = (await getTranslations({ locale, namespace: "a11y" }))("new_window");
  return (
    <LegalPage
      testId="mcp-docs-page"
      heading={tr("heading", { assistants: formatAiAssistants(locale) })}
      // The same words as the footer link that leads here (one string, one key).
      dateLines={[(await getTranslations({ locale, namespace: "nav.footer" }))("developers")]}
      sections={SECTIONS.map((section) => ({
        id: section.id,
        title: tr(`sections.${section.id}.title`),
        body: section.renderBody(tr, labels, newWindow),
      }))}
    />
  );
}
