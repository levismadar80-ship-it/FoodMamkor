// @ts-check
import { notFound } from "next/navigation";
import ViewportProbe from "./ViewportProbe";

/**
 * /dev/viewport (MEH-4347): an on-device measurement page for the iPhone
 * bottom-nav drift. Shows, live, every number Safari reports about the
 * viewport and where it says the bottom nav is, so one screenshot taken while
 * the nav floats tells whether code can see the drift at all.
 *
 * 404 on the production deployment only (VERCEL_ENV), so it opens on a
 * preview, on staging and locally. Not linked from anywhere. Internal tool:
 * its labels are fixtures, not copy (`app/[locale]/dev/**` is on the i18n
 * allowlist, MEH-1618).
 */
export default function ViewportProbePage() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return <ViewportProbe />;
}
