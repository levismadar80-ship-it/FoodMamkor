import Heading, { HEADING_SIZES, HEADING_VARIANTS } from "@/components/ui/Heading";
import { each, Rows } from "./_rows";

export default { title: "Heading" };
export const States = {
  render: () => (
    <Rows states={{
      ...each("", HEADING_VARIANTS, (variant) => <Heading variant={variant}>אוכל מבתי עסק מקומיים</Heading>),
      ...each("size", HEADING_SIZES, (size) => <Heading size={size}>אוכל מבתי עסק מקומיים</Heading>),
    }} />
  ),
};
