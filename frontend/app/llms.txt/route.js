// @ts-check
/**
 * MEH-3953: /llms.txt, built from the live catalog so every approved business
 * is listed. Rebuilt at most once an hour. If the API is unreachable the
 * pages section is still served, without the businesses.
 */
import { cacheLife } from "next/cache";
import { fetchAllProducers } from "@/lib/all-producers";
import { buildLlmsTxt } from "@/lib/llms-txt";

/**
 * MEH-3987: with cacheComponents a route handler is cached only through a
 * "use cache" function, so the hour this file was rebuilt at (`revalidate`)
 * is declared here. A build without the businesses is kept for a minute only.
 */
async function llmsText() {
  "use cache";
  let producers = null;
  try {
    producers = await fetchAllProducers();
  } catch {
    producers = null;
  }
  if (producers) cacheLife("hours");
  else cacheLife({ stale: 60, revalidate: 60, expire: 3600 });
  return buildLlmsTxt(producers);
}

export async function GET() {
  return new Response(await llmsText(), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
