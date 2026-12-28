// @ts-check
// MEH-4605: a layout for an [id] segment whose page is a client page that
// reads its id with useParams(). At build time the id is unknown, so a static
// shell can't be prerendered: the build stops with «client rendering was
// requested outside a Suspense boundary». Those pages used to pass only by
// accident: the root layout's canonical made every page's metadata wait for
// the request path. That canonical is gone (it leaked the home URL to every
// page), so such a segment re-exports this layout and says it outright:
// render per request.
//
//   export { default } from "@/lib/per-request-layout";
//
// __tests__/ClientParamPageRendersPerRequestGuard.test.js fails on a client
// [param] page with no such layout above it.
import { connection } from "next/server";

export default async function PerRequestLayout({ children }) {
  await connection();
  return children;
}
