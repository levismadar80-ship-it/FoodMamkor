// @ts-check
import { notFound } from "next/navigation";
import HomePage from "../../page";
import ViewportProbe from "../viewport/ViewportProbe";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

/**
 * /dev/viewport-home (MEH-4347): the real home page with the /dev/viewport
 * readout floated over it. The bottom-nav drift did not reproduce on the
 * plain measurement page on Sapir's iPhone (6/12) and she sees it on the
 * home page, so the readout has to run on that page. 404 on the production
 * deployment only.
 */
export default async function ViewportHomePage({ params }) {
  if (process.env.VERCEL_ENV === "production") notFound();
  return (
    <>
      <ViewportProbe bare />
      <HomePage params={params} />
    </>
  );
}
