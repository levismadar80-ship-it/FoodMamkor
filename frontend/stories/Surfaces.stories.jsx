import { Info, Package } from "@phosphor-icons/react";
import AppleButton from "@/components/ui/AppleButton";
import ArrowLink from "@/components/ui/ArrowLink";
import Box from "@/components/ui/Box";
import ChatBubble from "@/components/ui/ChatBubble";
import CheckGroup from "@/components/ui/CheckGroup";
import CheckMark from "@/components/ui/CheckMark";
import CountBadge from "@/components/ui/CountBadge";
import Dot from "@/components/ui/Dot";
import HoursRange from "@/components/ui/HoursRange";
import IconCircle from "@/components/ui/IconCircle";
import LabelWithPlace from "@/components/ui/LabelWithPlace";
import { SwitchRow } from "@/components/ui/Switch";
import { SURFACE_GROUNDS } from "@/components/ui/surface-look";
import { each, Rows } from "./_rows";

export default { title: "Surfaces and small parts" };
export const States = {
  render: () => (
    <Rows states={{
      ...each("box", SURFACE_GROUNDS, (/** @type {any} */ tone) => <Box tone={tone} className="p-3">תיבה</Box>),
      "icon in a circle": <IconCircle><Package size={20} aria-hidden="true" /></IconCircle>,
      "dot, count, check": <p className="flex items-center gap-3"><Dot /> <CountBadge>3</CountBadge> <CheckMark /></p>,
      "name and where it shows": <LabelWithPlace label="הלוגו" where="בראש הדף" />,
      "hours": <HoursRange from="08:00" to="14:00" onChange={() => {}} fromLabel="משעה" toLabel="עד שעה" onRemove={() => {}} removeLabel="הסרה" />,
      "ticks": <CheckGroup legend="ימים" items={["א", "ב"]} nameOf={(d) => d} checked={["א"]} onToggle={() => {}} testId="story-day" />,
      "setting with a switch": <SwitchRow id="story-switch" label="הזמנות באתר" sub="לקוחות שולחים הזמנה מהעמוד" checked onClick={() => {}} />,
      "link that leads on": <ArrowLink href="/producers">לכל בתי העסק</ArrowLink>,
      "chat": <ChatBubble from="assistant">אפשר לשאול כאן</ChatBubble>,
      "apple": <AppleButton onClick={() => {}} label="כניסה עם Apple" />,
      "info": <IconCircle tone="brand"><Info size={20} aria-hidden="true" /></IconCircle>,
    }} />
  ),
};
