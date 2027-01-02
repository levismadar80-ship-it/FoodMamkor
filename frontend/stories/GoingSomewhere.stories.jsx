import { Button } from "@/components/ui";
import AddToCalendarButton from "@/components/ui/AddToCalendarButton";
import BackLink from "@/components/ui/BackLink";
import CopyLine from "@/components/ui/CopyLine";
import ShareCodeButton from "@/components/ui/ShareCodeButton";
import CopyButton from "@/components/ui/CopyButton";
import CopyLabel from "@/components/ui/CopyLabel";
import EmailAddress from "@/components/ui/EmailAddress";
import ExternalLink from "@/components/ui/ExternalLink";
import GoogleButton from "@/components/ui/GoogleButton";
import MenuRow, { MenuList } from "@/components/ui/MenuRow";
import Pressable from "@/components/ui/Pressable";
import SourceLink from "@/components/ui/SourceLink";
import { OnDark } from "./_dark";
import { Rows } from "./_rows";

export default { title: "Links out, copy and special buttons" };
const COPY = { copy: "העתקה", copied: "הועתק", copyFailed: "לא הצלחנו להעתיק" };
const SLOT = { uid: "story", start: "2026-12-24T08:00:00Z", end: "2026-12-24T09:00:00Z", title: "איסוף הזמנה" };

export const States = {
  render: () => (
    <Rows states={{
      "menu rows": <MenuList><li><MenuRow href="/favorites">מועדפים</MenuRow></li><li><MenuRow onClick={() => {}} tone="danger">התנתקות</MenuRow></li></MenuList>,
      back: <BackLink href="/" label="חזרה לכל המוצרים" />,
      "back, over a photo": <OnDark><div data-business-actions="photo"><BackLink href="/" label="חזרה" variant="overlay" /></div></OnDark>,
      "out of the site": <ExternalLink href="https://example.com" newTab className="underline">Waze</ExternalLink>,
      "an email address": <ExternalLink href="mailto:orders@a-long-business-name.example.com" dir="ltr" className="underline"><EmailAddress email="orders@a-long-business-name.example.com" /></ExternalLink>,
      source: <SourceLink href="https://example.com">משרד הבריאות</SourceLink>,
      "copy link": <CopyLine value="https://example.test/order/demo-pickup" testId="story-copy-link" labels={COPY} />,
      "share pickup": <ShareCodeButton text="Demo pickup 123" />,
      "share pickup, medium": <ShareCodeButton size="md" text={() => "Demo pickup 123"} testId="story-share-medium" />,
      copy: <CopyButton value="123" testId="story-copy" labels={COPY} />,
      "copy, icon only": <CopyButton value="123" testId="story-copy-icon" labels={COPY} iconOnly variant="ghost" />,
      "copied just now": <Button variant="outlined" size="sm"><CopyLabel copied label="העתקה" copiedLabel="הועתק" /></Button>,
      calendar: <AddToCalendarButton slot={SLOT} />,
      google: <GoogleButton label="להמשיך עם Google" onClick={() => {}} testId="story-google" />,
      "google, large": <GoogleButton label="להמשיך עם Google" onClick={() => {}} size="lg" testId="story-google-lg" />,
      "google, working": <GoogleButton label="להמשיך עם Google" onClick={() => {}} loading testId="story-google-busy" />,
      "a row that is pressed": <Pressable className="w-full text-start p-4 rounded-lg hover:bg-background-alt focus-ring">רות לוי</Pressable>,
      "a word that is pressed": <Pressable tapArea className="text-sm text-primary underline focus-ring">עוד</Pressable>,
      "a row, working": <Pressable loading className="w-full text-start p-4 rounded-lg focus-ring">רות לוי</Pressable>,
      "a row, disabled": <Pressable disabled className="w-full text-start p-4 rounded-lg focus-ring">רות לוי</Pressable>,
    }} />
  ),
};
