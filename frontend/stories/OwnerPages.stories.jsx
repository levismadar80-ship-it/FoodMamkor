import { MapPin } from "@phosphor-icons/react";
import { Button, Heading, Input } from "@/components/ui";
import DashboardPage, { TEMPLATE_WIDTH } from "@/components/ui/DashboardPage";
import FactLine from "@/components/ui/FactLine";
import FoldCard from "@/components/ui/FoldCard";
import FormSection from "@/components/ui/FormSection";
import InstantSaveStatus from "@/components/ui/InstantSaveStatus";
import PageHeader from "@/components/ui/PageHeader";
import PreviewBanner from "@/components/ui/PreviewBanner";
import StepNumber from "@/components/ui/StepNumber";
import { each, Rows } from "./_rows";

export default {
  title: "The owner's pages",
  // One page has one h1; here several headers stand side by side.
  parameters: { a11y: { config: { rules: [{ id: "page-has-heading-one", enabled: false }] } } },
};
const BACK = { href: "/producer/dashboard", label: "חזרה ללוח" };

export const Page = {
  render: () => (
    <Rows states={{
      ...each("", TEMPLATE_WIDTH, (template) => <DashboardPage template={template} title="המוצרים שלי" back={BACK}><p>תוכן העמוד</p></DashboardPage>),
      "header, only a title": <PageHeader title="המוצרים שלי" />,
      "header, everything": <PageHeader title="המוצרים שלי" back={BACK} description="מה שמופיע בעמוד בית העסק" action={<Button>הוספה</Button>} links={<Button variant="text" size="sm">תצוגה מקדימה</Button>} />,
    }} />
  ),
};
export const Parts = {
  render: () => (
    <Rows states={{
      "form section": <FormSection title="מתי ואיפה"><Input label="כתובת" /></FormSection>,
      "fold card": <FoldCard summary={<Heading level={3} size={4} variant="sans">משלוחים</Heading>}>ראשון עד חמישי</FoldCard>,
      "preview strip": <PreviewBanner>כך הלקוחות רואים את העמוד</PreviewBanner>,
      "step number": <StepNumber n={1} />,
      "fact line": <FactLine icon={MapPin}>קצרין</FactLine>,
      "fact line, dark words": <FactLine icon={MapPin} tone="text">קצרין</FactLine>,
      "fact line, no icon": <FactLine>קצרין</FactLine>,
      saved: <InstantSaveStatus saved savedText="נשמר" errorMsg={null} />,
      "not saved": <InstantSaveStatus saved={false} savedText="נשמר" errorMsg="לא הצלחנו לשמור" />,
    }} />
  ),
};
