import { useState } from "react";
import { Bag, CaretLeft } from "@phosphor-icons/react";
import { Button } from "@/components/ui";
import OfferCard from "@/components/ui/OfferCard";
import OfferListMedia from "@/components/ui/OfferListMedia";
import OfferRow from "@/components/ui/OfferRow";
import OffNotice from "@/components/ui/OffNotice";
import PrepayButton from "@/components/ui/PrepayButton";
import RefundNote from "@/components/ui/RefundNote";
import RollingAmount from "@/components/ui/RollingAmount";
import { GroupBuyProgressMark } from "@/components/ui/SeedProgressMark";
import StatePill from "@/components/ui/StatePill";
import StruckPrice from "@/components/ui/StruckPrice";
import { Rows } from "./_rows";

export default { title: "Offers and prices" };
const PHOTO = "/og-image.jpg";
const bag = <Bag size={22} aria-hidden="true" />;
const rail = <><b>24</b><small>דצמבר</small></>;

export const Cards = {
  render: () => (
    <Rows states={{
      "a link": <OfferCard href="/rescue" testId="story-offer-link" icon={bag} title="שקית הפתעה מהמאפייה" trailing={<CaretLeft size={18} aria-hidden="true" />} lines={<p>זכרון יעקב</p>} price="₪35" worth="₪70" unit="לשקית" saving="חיסכון של ₪35" bandStart={<StatePill tone="success">נשארו 3</StatePill>} bandEnd="עד 18:00" />,
      "with buttons": <OfferCard testId="story-offer-box" title="שמן זית, 5 ליטר" price="₪180" worthNote="שווי משוער ₪220"><Button>הצטרפות</Button></OfferCard>,
      "only a name": <OfferCard testId="story-offer-bare" title="שמן זית, 5 ליטר" />,
      "row, no photo": <OfferRow href="/rescue" testId="story-row" partPrefix="story-row" photo={null} tile={bag} rail={rail}><b>שקית הפתעה מהמאפייה</b></OfferRow>,
      "row, photo and facts below": <OfferRow href="/rescue" testId="story-row-photo" partPrefix="story-row-photo" photo={PHOTO} tile={bag} rail={rail} below={<span>זכרון יעקב</span>}><b>שקית הפתעה מהמאפייה</b></OfferRow>,
      "row, first in the list": <OfferRow href="/rescue" testId="story-row-lead" partPrefix="story-row-lead" photo={PHOTO} tile={bag} rail={rail} lead><b>שקית הפתעה מהמאפייה</b></OfferRow>,
      "picture frame": <OfferListMedia variant="thumbnail" className="bg-cover bg-center" style={{ backgroundImage: `url(${PHOTO})` }} aria-hidden="true">{" "}</OfferListMedia>,
    }} />
  ),
};

function Total() {
  const [sum, setSum] = useState(120);
  return <Button onClick={() => setSum(sum + 45)}><RollingAmount text={`להזמנה · ₪${sum}`} amount={String(sum)} /></Button>;
}
export const Money = {
  render: () => (
    <Rows states={{
      struck: <StruckPrice className="text-sm">₪70</StruckPrice>,
      "a sum that changes": <Total />,
      "pay before pickup": <PrepayButton link="https://example.com/pay" code="A41" testId="story-prepay" />,
      "pay a deposit": <PrepayButton link="https://example.com/pay" timing="deposit" align="start" testId="story-deposit" />,
      refund: <RefundNote name="מאפיית הכפר" />,
    }} />
  ),
};
export const Progress = {
  render: () => (
    <Rows states={{
      "nobody yet": <GroupBuyProgressMark commits={0} min={5} label="0 מתוך 5" />,
      "on the way": <GroupBuyProgressMark commits={3} min={5} label="3 מתוך 5" />,
      reached: <GroupBuyProgressMark commits={5} min={5} funded label="5 מתוך 5" />,
      large: <GroupBuyProgressMark commits={3} min={10} size="lg" label="3 מתוך 10" />,
      "more than ten": <GroupBuyProgressMark commits={14} min={40} label="14 מתוך 40" />,
      "more than ten, large": <GroupBuyProgressMark commits={14} min={40} size="lg" label="14 מתוך 40" />,
      off: <OffNotice>הסדנה הסתיימה</OffNotice>,
      "off, with a link": <OffNotice href="/events" linkLabel="לכל האירועים">האירוע בוטל</OffNotice>,
      "off, with what is next": <OffNotice next={<OfferCard testId="story-next" title="הסדנה הבאה" />}>הסדנה הסתיימה</OffNotice>,
    }} />
  ),
};
