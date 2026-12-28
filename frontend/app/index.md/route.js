// @ts-check
/**
 * MEH-2109: /index.md, the Markdown twin of /llms.txt for agents that ask for
 * Markdown (Ora `markdown-url-fallback` · `markdown-negotiation`): the same
 * text, served as text/markdown. Advertised by the Link header on the home page.
 */
import { llmsText } from "@/lib/llms-text";

export async function GET() {
  return new Response(await llmsText(), {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      Vary: "Accept",
      // MEH-2109: same text as /llms.txt, which stays the indexable copy.
      "X-Robots-Tag": "noindex",
    },
  });
}
