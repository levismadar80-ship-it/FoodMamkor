// @ts-check
/**
 * MEH-3953: /llms.txt, built from the live catalog so every approved business
 * is listed. Rebuilt at most once an hour. If the API is unreachable the
 * pages section is still served, without the businesses. The cached text
 * lives in lib/llms-text.js, shared with /index.md and /llms.md (MEH-2109).
 */
import { llmsText } from "@/lib/llms-text";

export async function GET() {
  return new Response(await llmsText(), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
