// @ts-check
/**
 * Module:   admin/copy (page)
 * Purpose:  MEH-3672. Server wrapper for «טקסטים באתר»: hands the Hebrew
 *           messages and the generated screen index to the client screen,
 *           so the browser does no fetch. Access is the admin shell's, like
 *           every /admin page (AdminLayoutClient.jsx); the text itself is the
 *           public site copy.
 * History:  MEH-3672 (creation).
 */
import he from "@/messages/he.json";
import index from "@/lib/copy-screens.json";
import CopyScreenClient from "./CopyScreenClient";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

export default function AdminCopyPage() {
  return <CopyScreenClient messages={he} index={index} />;
}
