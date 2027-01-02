import InlineMessage, { MESSAGE_SIZES, MESSAGE_TONES } from "@/components/ui/InlineMessage";
import { each, Rows } from "./_rows";

export default { title: "InlineMessage" };
export const States = {
  render: () => (
    <Rows states={{
      ...each("text", MESSAGE_TONES, (tone) => <InlineMessage tone={tone}>הפרטים נשמרו</InlineMessage>),
      ...each("box", MESSAGE_TONES, (tone) => <InlineMessage tone={tone} variant="box" className="px-4 py-3">הפרטים נשמרו</InlineMessage>),
      ...each("size", MESSAGE_SIZES, (size) => <InlineMessage size={size}>הפרטים נשמרו</InlineMessage>),
    }} />
  ),
};
