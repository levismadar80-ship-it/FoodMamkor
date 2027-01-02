import PageTitle, { TITLE_KINDS, TITLE_TONES } from "@/components/ui/PageTitle";
import SectionHeading, { SECTION_HEADING_ROLES } from "@/components/ui/SectionHeading";
import { OnDark } from "./_dark";
import { each, Rows } from "./_rows";

export default { title: "PageTitle and SectionHeading" };
export const States = {
  // One page has one h1; here every kind stands side by side.
  parameters: { a11y: { config: { rules: [{ id: "page-has-heading-one", enabled: false }] } } },
  render: () => (
    <Rows states={{
      ...each("title", TITLE_KINDS, (kind) => <PageTitle kind={kind}>ההזמנות שלי</PageTitle>),
      ...each("title", TITLE_TONES, (tone) => (tone.startsWith("on") ? <OnDark><PageTitle tone={tone}>ההזמנות שלי</PageTitle></OnDark> : <PageTitle tone={tone}>ההזמנות שלי</PageTitle>)),
      ...each("section", SECTION_HEADING_ROLES, (size) => <SectionHeading size={size}>שעות פתיחה</SectionHeading>),
    }} />
  ),
};
