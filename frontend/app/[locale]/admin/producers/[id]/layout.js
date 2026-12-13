// @ts-check
import { connection } from "next/server";

// MEH-4605: this [id] page is a client page that reads its id with
// useParams(). At build time the id is unknown, so a static shell can't be
// prerendered: the build stops with «client rendering was requested outside
// a Suspense boundary». It used to pass only by accident: the root layout's
// canonical made every page's metadata wait for the request path, so the page
// was never prerendered. That canonical is gone (it leaked the home URL to
// every page), so this segment says it outright: render per request.
export default async function PerRequestIdLayout({ children }) {
  await connection();
  return children;
}
