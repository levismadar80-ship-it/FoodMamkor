import { MagnifyingGlass } from "@phosphor-icons/react";
import { Button } from "@/components/ui";
import { BUTTON_SIZES, BUTTON_VARIANTS } from "@/components/ui/button-look";
import { OnDark } from "./_dark";
import { each, Rows } from "./_rows";

export default { title: "Button" };
export const States = {
  render: () => (
    <Rows states={{
      ...each("", BUTTON_VARIANTS, (variant) => (variant === "onDark" ? <OnDark><Button variant={variant}>שמירה</Button></OnDark> : <Button variant={variant}>שמירה</Button>)),
      ...each("size", BUTTON_SIZES, (size) => <Button size={size}>שמירה</Button>),
      icon: <Button leadingIcon={<MagnifyingGlass size={18} />}>חיפוש</Button>,
      disabled: <Button disabled>שמירה</Button>,
      loading: <Button loading>שמירה</Button>,
      success: <Button saved savedText="נשמר">שמירה</Button>,
    }} />
  ),
};
