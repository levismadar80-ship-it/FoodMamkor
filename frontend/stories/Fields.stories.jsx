import { useState } from "react";
import { MagnifyingGlass } from "@phosphor-icons/react";
import { Input } from "@/components/ui";
import Checkbox from "@/components/ui/Checkbox";
import DateField from "@/components/ui/DateField";
import PasswordField from "@/components/ui/PasswordField";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import TimeOfDaySelect from "@/components/ui/TimeOfDaySelect";
import { Rows } from "./_rows";

const TOWNS = [<option key="z">זכרון יעקב</option>, <option key="h">חדרה</option>];
const PASSWORD = { label: "סיסמה", showLabel: "הצגת הסיסמה", hideLabel: "הסתרת הסיסמה" };

export default { title: "Fields" };
/** @param {Record<string, import("react").ReactNode>} states */
const show = (states) => ({ render: () => <Rows states={states} /> });

export const InputStates = show({
  empty: <Input label="שם" placeholder="שם מלא" helperText="כפי שיופיע בפרופיל" />,
  required: <Input label="שם" required />,
  filled: <Input label="שם" defaultValue="רות לוי" />,
  error: <Input label="שם" defaultValue="?" error="יש להזין לפחות 3 אותיות" />,
  success: <Input label="שם" defaultValue="רות לוי" success successText="נשמר" />,
  disabled: <Input label="שם" defaultValue="רות לוי" disabled />,
  small: <Input size="sm" label="מחיר" startAdornment="₪" defaultValue="45" />,
  icon: <Input type="search" label="יישוב" startAdornment={<MagnifyingGlass size={16} aria-hidden="true" />} />,
  "left to right": <Input type="email" label="מייל" placeholder="you@example.com" />,
});
export const SelectStates = show({
  filled: <Select label="יישוב" helperText="בחירה אחת">{TOWNS}</Select>,
  error: <Select label="יישוב" error="יש לבחור יישוב">{TOWNS}</Select>,
  disabled: <Select label="יישוב" disabled>{TOWNS}</Select>,
  small: <Select inline size="xs" aria-label="יישוב">{TOWNS}</Select>,
});
export const TextareaStates = show({
  empty: <Textarea label="הערה" placeholder="כמה מילים" helperText="עד 300 תווים" />,
  error: <Textarea label="הערה" defaultValue="..." error="הטקסט ארוך מדי" />,
  disabled: <Textarea label="הערה" defaultValue="בלי בצל" disabled />,
});
export const CheckboxStates = show({
  off: <Checkbox>משלוח</Checkbox>,
  on: <Checkbox defaultChecked>משלוח</Checkbox>,
  radio: <Checkbox radio name="r" defaultChecked>משלוח</Checkbox>,
  error: <Checkbox invalid>משלוח</Checkbox>,
  disabled: <Checkbox disabled>משלוח</Checkbox>,
});
export const PasswordStates = show({
  empty: <PasswordField {...PASSWORD} />,
  error: <PasswordField {...PASSWORD} defaultValue="abc" error="הסיסמה קצרה מדי" />,
});

function Times() {
  const [time, setTime] = useState("08:00");
  const [day, setDay] = useState("2026-12-24");
  return (
    <Rows states={{
      time: <TimeOfDaySelect ariaLabel="שעה" value={time} onChange={setTime} />,
      "day empty": <DateField label="מתאריך" value="" onChange={setDay} />,
      "day filled": <DateField label="עד תאריך" value={day} onChange={setDay} min="2026-12-01" max="2027-03-01" />,
    }} />
  );
}
export const DayAndTime = { render: () => <Times /> };
