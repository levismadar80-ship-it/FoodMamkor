import { useState } from "react";
import PillChoice, { CHOICE_LAYOUTS } from "@/components/ui/PillChoice";
import PillTabs from "@/components/ui/PillTabs";
import RadioCard from "@/components/ui/RadioCard";
import Switch from "@/components/ui/Switch";
import ToggleChips from "@/components/ui/ToggleChips";
import WeekdayChips from "@/components/ui/WeekdayChips";
import { each, Rows } from "./_rows";

export default { title: "Choices" };
const WAYS = [{ value: "pickup", label: "איסוף עצמי" }, { value: "delivery", label: "משלוח" }];

function All() {
  const [way, setWay] = useState("pickup");
  const [chips, setChips] = useState(["pickup"]);
  const [days, setDays] = useState(/** @type {number | null} */ (3));
  const [on, setOn] = useState(true);
  return (
    <>
      <span id="story-choices" hidden>אפשרויות</span>
      <Rows states={{
        "switch on": <Switch checked={on} onClick={() => setOn(!on)} aria-label="משלוחים" />,
        "switch off": <Switch checked={false} aria-label="משלוחים" />,
        "switch disabled": <Switch checked disabled aria-label="משלוחים" />,
        ...each("choice", CHOICE_LAYOUTS, (layout) => <PillChoice layout={layout} label={`קבלה ${layout}`} value={way} options={WAYS} onChange={setWay} testId={`story-${layout}`} />),
        "toggle chips": <ToggleChips labelledBy="story-choices" options={WAYS} value={chips} onToggle={(v) => setChips(chips.includes(v) ? chips.filter((c) => c !== v) : [...chips, v])} testIdPrefix="story-chip" />,
        weekdays: <WeekdayChips labelledBy="story-choices" value={days} onChange={setDays} testIdPrefix="story-day" />,
        "radio card on": <RadioCard id="story-a" name="how" value="a" label="איסוף עצמי" hint="מבית העסק" checked onPick={() => {}} />,
        "radio card disabled": <RadioCard id="story-b" name="how-off" value="b" label="משלוח" checked={false} disabled onPick={() => {}} />,
        tabs: <><PillTabs label="הזמנות" idPrefix="story" tabs={WAYS} value={way} onChange={setWay} />{WAYS.map((w) => <div key={w.value} role="tabpanel" id={`story-panel-${w.value}`} aria-labelledby={`story-tab-${w.value}`} hidden={w.value !== way}>{w.label}</div>)}</>,
      }} />
    </>
  );
}
export const States = { render: () => <All /> };
