import { useState } from "react";
import { Truck, X } from "@phosphor-icons/react";
import { Badge, Button } from "@/components/ui";
import DisclosureRow, { DISCLOSURE_LOOKS } from "@/components/ui/DisclosureRow";
import EmptyState from "@/components/ui/EmptyState";
import IconButton from "@/components/ui/IconButton";
import InfoDisclosureRow from "@/components/ui/InfoDisclosureRow";
import Popover from "@/components/ui/Popover";
import Tooltip from "@/components/ui/Tooltip";
import { each, Rows } from "./_rows";

export default { title: "What opens, and what is empty" };
/** @param {{ start?: boolean }} props */
function Info({ start = false }) {
  const [open, setOpen] = useState(start);
  return <InfoDisclosureRow icon={Truck} title="משלוחים" summary="לאזור חיפה" open={open} onToggle={() => setOpen(!open)}>ראשון עד חמישי</InfoDisclosureRow>;
}
export const States = {
  render: () => (
    <Rows states={{
      ...each("open", DISCLOSURE_LOOKS, (look) => <DisclosureRow look={look} label="שעות פתיחה" defaultOpen>ראשון עד חמישי</DisclosureRow>),
      "list, closed": <DisclosureRow label="שעות פתיחה">ראשון עד חמישי</DisclosureRow>,
      "fact row": <InfoDisclosureRow icon={Truck} title="משלוחים" summary="לאזור חיפה" />,
      "fact row that opens": <Info />,
      "fact row, open": <Info start />,
      "icon button": <IconButton label="סגירה" className="w-11 h-11 rounded-full"><X size={20} aria-hidden="true" /></IconButton>,
      "icon button, busy": <IconButton label="סגירה" loading className="w-11 h-11 rounded-full"><X size={20} aria-hidden="true" /></IconButton>,
      popover: <Popover trigger={<Button variant="text" size="sm">מה זה?</Button>}>התעודה בתוקף</Popover>,
      tooltip: <Tooltip content="התעודה בתוקף"><Badge>אורגני</Badge></Tooltip>,
      empty: <EmptyState title="אין הזמנות" description="הזמנות חדשות יופיעו כאן" ctaLabel="להוספת מוצר" ctaHref="/" />,
    }} />
  ),
};
