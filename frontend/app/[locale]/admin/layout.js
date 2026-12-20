// @ts-check
import RouteMessagesProvider from "@/components/i18n/RouteMessagesProvider";
import AdminLayoutClient from "./AdminLayoutClient";
import { AutofillScope } from "@/components/ui/autofill-scope";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-3177: never indexed. robots.txt alone did not cover the bare URL
// (its rule had a trailing slash), and a robots block without noindex still
// lets a linked URL appear in results.
export const metadata = { robots: { index: false, follow: false } };

// MEH-2233: server wrapper so the admin tree gets the namespaces the root
// client provider omits. The shell itself is unchanged in AdminLayoutClient.jsx.
// MEH-4467: every admin screen holds other people's details (businesses, leads,
// owners), so the browser must not offer the admin's own saved email, phone,
// name or address in them: one AutofillScope for the whole tree.
export default function AdminLayout({ children }) {
  return (
    <RouteMessagesProvider>
      <AutofillScope>
        <AdminLayoutClient>{children}</AdminLayoutClient>
      </AutofillScope>
    </RouteMessagesProvider>
  );
}
