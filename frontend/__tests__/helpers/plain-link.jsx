// A Link that is a plain <a>, for a test that mocks "@/i18n/navigation":
//   vi.mock("@/i18n/navigation", async () => ({ Link: (await import("./helpers/plain-link")).PlainLink }));
export function PlainLink({ children, href, ...props }) {
  return <a href={href} {...props}>{children}</a>;
}
