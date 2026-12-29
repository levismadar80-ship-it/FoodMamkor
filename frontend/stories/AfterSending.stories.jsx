import DoneMessage from "@/components/ui/DoneMessage";
import LongWaitNote from "@/components/ui/LongWaitNote";
import OptionalMark from "@/components/ui/OptionalMark";
import RequiredNote from "@/components/ui/RequiredNote";
import { WindowLoading } from "@/components/ui/window-chunk";
import { Rows } from "./_rows";

export default {
  title: "Notes, waiting and done",
  parameters: { a11y: { config: { rules: [{ id: "page-has-heading-one", enabled: false }] } } },
};
export const Done = {
  render: () => (
    <Rows states={Object.fromEntries((/** @type {const} */ (["page", "step", "section", "panel"])).map((heading) => [heading, (
      <DoneMessage key={heading} heading={heading} title="ההודעה נשלחה" body="נחזור אליך במייל" primary={{ label: "לדף הבית", href: "/" }} secondary={{ label: "הודעה נוספת", onClick: () => {} }} />
    )]))} />
  ),
};
export const Notes = {
  render: () => (
    <Rows states={{
      "done, only a title": <DoneMessage title="ההודעה נשלחה" />,
      required: <RequiredNote />,
      optional: <span>טלפון <OptionalMark /></span>,
      "up to a minute": <LongWaitNote />,
      "up to a minute, part 2 of 3": <LongWaitNote part={{ n: 2, total: 3 }} />,
    }} />
  ),
};
export const WindowOnItsWay = { render: () => <Rows states={{ loading: <WindowLoading /> }} /> };
