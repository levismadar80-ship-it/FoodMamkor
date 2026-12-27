// @ts-check
/**
 * MEH-2109 (Ora `auth-md`): /auth.md, how an agent gets access to Mehamakor,
 * in prose. The machine-readable source is the OAuth metadata the backend
 * serves (backend/app/services/oauth_server.py); this page only explains it,
 * and points at it, so it never states an endpoint the metadata does not.
 */
import { SITE_URL } from "@/lib/env";

const BODY = `# Mehamakor: access for AI agents

## No sign-in needed to read

Everything a visitor can see without an account is open to agents with no
key and no sign-in:

- MCP server (read only): ${SITE_URL}/api/mcp
- HTTP API: ${SITE_URL}/openapi.json
- Catalog as text: ${SITE_URL}/llms.txt

Limit: 60 requests a minute per IP on the public MCP server.

## Acting for a person: OAuth 2.1

Two MCP servers act for a signed-in person, and only after that person
approves the connection on the site:

| Server | For | Scopes |
|---|---|---|
| ${SITE_URL}/api/mcp/owner | a business owner, managing her own page and orders | \`business:read\` \`business:write\` |
| ${SITE_URL}/api/mcp/customer | a customer: her own orders, sign-ups and bag reservations (when it is on; otherwise its metadata answers 404) | \`orders:read\` \`orders:write\` \`signups:write\` |

How a client connects:

1. Call the server without a token. The \`401\` names the protected-resource
   metadata (RFC 9728) in \`WWW-Authenticate\`.
2. Read the authorization server metadata (RFC 8414):
   ${SITE_URL}/.well-known/oauth-authorization-server
3. Register (RFC 7591) at the \`registration_endpoint\`, or use a client ID
   metadata document. Clients are public: no client secret.
4. Send the person to the \`authorization_endpoint\` with PKCE (\`S256\`) and
   the server's URL as \`resource\` (RFC 8707). She signs in on the site and
   approves.
5. Exchange the code at the \`token_endpoint\`. Access tokens last an hour;
   refresh tokens rotate.

The person can disconnect any app from her account settings. A connection
also ends when she changes her password or signs out of every device.

## Never

- Never ask the person for her password, or sign in for her.
- Never act on an order or a page change before she approves it in the
  conversation.

Docs: ${SITE_URL}/mcp
`;

export function GET() {
  return new Response(BODY, { headers: { "Content-Type": "text/markdown; charset=utf-8" } });
}
