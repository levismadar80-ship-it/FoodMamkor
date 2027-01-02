import Card, { CARD_PADDINGS, CARD_TONES } from "@/components/ui/Card";
import { each, Rows } from "./_rows";

export default { title: "Card" };
export const States = {
  render: () => (
    <Rows states={{
      ...each("", CARD_TONES, (tone) => <Card tone={tone}>שעות פתיחה</Card>),
      ...each("padding", CARD_PADDINGS, (padding) => <Card padding={padding}>שעות פתיחה</Card>),
    }} />
  ),
};
