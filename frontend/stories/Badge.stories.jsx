import Badge, { BADGE_SIZES, BADGE_VARIANTS } from "@/components/ui/Badge";
import ShowMore from "@/components/ui/ShowMore";
import StatePill from "@/components/ui/StatePill";
import { STATUS_CLASSES } from "@/lib/dashboard-status-classes";
import { each, Rows } from "./_rows";

export default { title: "Badge, StatePill and ShowMore" };
export const States = {
  render: () => (
    <Rows states={{
      ...each("badge", BADGE_VARIANTS, (variant) => <Badge variant={variant}>מאומת</Badge>),
      ...each("badge size", BADGE_SIZES, (size) => <Badge size={size}>אורגני</Badge>),
      "badge with an explanation": <Badge tooltip="התעודה בתוקף">אורגני</Badge>,
      ...each("pill", STATUS_CLASSES, (tone) => <StatePill tone={tone}>בטיפול</StatePill>),
      "show more": <ShowMore onClick={() => {}} label="עוד ביקורות" />,
      "show more, open": <ShowMore size="inline" expanded onClick={() => {}} label="פחות" />,
      "show more, disabled": <ShowMore disabled onClick={() => {}} label="עוד ביקורות" />,
    }} />
  ),
};
