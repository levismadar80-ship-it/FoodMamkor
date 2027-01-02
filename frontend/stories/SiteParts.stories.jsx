import { Info } from "@phosphor-icons/react";
import { Button } from "@/components/ui";
import ActionButton, { AddButton, RowAction } from "@/components/ui/ActionButton";
import AvatarPhoto from "@/components/ui/AvatarPhoto";
import BusinessRating from "@/components/ui/BusinessRating";
import ButtonSpinner from "@/components/ui/ButtonSpinner";
import { DISCOVERY_ACTION_TARGET, DiscoveryActionPill } from "@/components/ui/DiscoveryActionPill";
import DotFacts from "@/components/ui/DotFacts";
import EmailField from "@/components/ui/EmailField";
import MarkedText from "@/components/ui/MarkedText";
import Notice, { NoticeLine } from "@/components/ui/Notice";
import OpenCaret from "@/components/ui/OpenCaret";
import PhoneField from "@/components/ui/PhoneField";
import PlanTable from "@/components/ui/PlanTable";
import ProgressBar from "@/components/ui/ProgressBar";
import RatingDistribution from "@/components/ui/RatingDistribution";
import RemovedRow from "@/components/ui/RemovedRow";
import TextCount from "@/components/ui/TextCount";
import WindowHead from "@/components/ui/WindowHead";
import { Rows } from "./_rows";

export default { title: "Site parts" };

const nothing = () => {};
/** @param {number} stars @param {number} count */
const starsLabel = (stars, count) => `${stars} כוכבים: ${count}`;

export const Actions = {
  render: () => (
    <Rows states={{
      share: <ActionButton action="share">שיתוף</ActionButton>,
      "share, the main action": <ActionButton action="share" variant="primary">שיתוף הפוסט</ActionButton>,
      "copied a moment ago": <ActionButton action="copy" done>הועתק</ActionButton>,
      busy: <ActionButton action="refresh" loading>רענון</ActionButton>,
      "add to a list": <AddButton>הוספת מוצר</AddButton>,
      "add inside a form": <AddButton size="small">הוספת שעה</AddButton>,
      "edit and delete a row": <div style={{ display: "flex", gap: 8 }}><RowAction action="edit" label="עריכה: לחם מחמצת" /><RowAction action="delete" label="מחיקה: לחם מחמצת" /></div>,
      "a pill in search": <button type="button" className={DISCOVERY_ACTION_TARGET}><DiscoveryActionPill>קרוב אליי</DiscoveryActionPill></button>,
      "loading sign": <ButtonSpinner />,
    }} />
  ),
};

export const SmallFacts = {
  render: () => (
    <Rows states={{
      "a photo": <AvatarPhoto src="/og-image.jpg" alt="רות לוי" width={48} height={48} className="h-12 w-12 rounded-full object-cover" />,
      "a photo that did not load": <AvatarPhoto src="/missing.jpg" alt="רות לוי" width={48} height={48}><span>ר</span></AvatarPhoto>,
      rating: <BusinessRating business={{ avg_rating: 4.8, reviews_count: 120 }} testId="story-rating" />,
      "ratings, a few": <RatingDistribution counts={{ 5: 9, 4: 2, 3: 0, 2: 0, 1: 1 }} total={12} rowLabel={starsLabel} />,
      "ratings, none": <RatingDistribution counts={{}} total={0} rowLabel={starsLabel} />,
      "one fact": <DotFacts facts={["חיפה"]} />,
      "many facts": <DotFacts facts={["חיפה", "משלוחים לכל הצפון", "פתוח עד 18:00", "מינימום 120 ₪", "כשר בהשגחת הרבנות"]} />,
      "goes on": <MarkedText mark="next">לכל ההזמנות</MarkedText>,
      "goes back": <MarkedText mark="back">לכל ההזמנות</MarkedText>,
      done: <MarkedText mark="done">נשמר</MarkedText>,
      "closed and open": <span>עוד <OpenCaret open={false} /> פחות <OpenCaret open /></span>,
      "bar, empty": <ProgressBar share={0} label="עד המינימום" />,
      "bar, half": <ProgressBar share={0.5} label="עד המינימום" />,
      "bar, full": <ProgressBar share={1} label="עד המינימום" />,
      "bar, rating": <ProgressBar share={0.7} tone="rating" label="5 כוכבים" />,
      "near the limit": <TextCount count={450} max={500} />,
      "at the limit": <TextCount count={500} max={500} />,
    }} />
  ),
};

export const Messages = {
  render: () => (
    <Rows states={{
      telling: <Notice icon={Info}>ההזמנה מחכה לאישור של בית העסק.</Notice>,
      warning: <Notice tone="warning">בית העסק סגור בחג.</Notice>,
      "two facts": <Notice><NoticeLine>איסוף עד 14:00.</NoticeLine><NoticeLine>התשלום בבית העסק.</NoticeLine></Notice>,
      "a row was removed": <RemovedRow name="לחם מחמצת" onUndo={nothing} />,
      plans: <PlanTable names={["בסיסי", "מורחב"]} rows={[{ key: "price", label: "מחיר", first: "חינם", second: "120 ₪ לחודש", big: true }, { key: "orders", label: "הזמנות", first: "בוואטסאפ", second: "באתר ובוואטסאפ" }]} />,
    }} />
  ),
};

export const TypedFields = {
  render: () => (
    <Rows states={{
      "email, empty": <EmailField value="" onChange={nothing} />,
      "email, missing": <EmailField value="" invalid onChange={nothing} />,
      "email, wrong": <EmailField value="ruth@" invalid onChange={nothing} />,
      "phone, empty": <PhoneField value="" onChange={nothing} />,
      "phone, wrong": <PhoneField value="05" invalid onChange={nothing} />,
    }} />
  ),
};

export const TopOfAWindow = {
  render: () => (
    <Rows states={{
      "title and close": <WindowHead title="שעות נוספות" onClose={nothing} closeLabel="סגירה" />,
      "with an explanation": <WindowHead title="שעות נוספות" onClose={nothing} closeLabel="סגירה">השעות האלה נוספות לשעות הקבועות.</WindowHead>,
      centered: <WindowHead title="כניסה לחשבון" onClose={nothing} closeLabel="סגירה" centered><Button variant="text" size="sm">למה צריך?</Button></WindowHead>,
      "a long title": <WindowHead title="שעות נוספות לאיסוף עצמי בערב חג ובחול המועד" onClose={nothing} closeLabel="סגירה" stuck />,
    }} />
  ),
};
