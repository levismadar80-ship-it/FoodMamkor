import Link, { LINK_VARIANTS } from "@/components/ui/Link";
import { each, Rows } from "./_rows";

export default { title: "Link" };
export const States = {
  render: () => (
    <Rows states={{
      ...each("", LINK_VARIANTS, (variant) => <Link href="/map" variant={variant}>מפה</Link>),
      "nav active": <Link href="/map" variant="nav" active>מפה</Link>,
    }} />
  ),
};
