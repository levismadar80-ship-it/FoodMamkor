import { Button } from "@/components/ui";
import ActionRow from "@/components/ui/ActionRow";
import { Rows } from "./_rows";

export default { title: "ActionRow" };
export const States = {
  render: () => (
    <Rows states={{
      one: <ActionRow><Button>שמירה</Button></ActionRow>,
      two: <ActionRow><Button>שמירה</Button><Button variant="outlined">ביטול</Button></ActionRow>,
      "one disabled": <ActionRow><Button disabled>שמירה</Button><Button variant="outlined">ביטול</Button></ActionRow>,
    }} />
  ),
};
