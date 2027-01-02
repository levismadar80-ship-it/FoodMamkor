import { useState } from "react";
import ChoiceDisclosure from "@/components/ui/ChoiceDisclosure";
import DateCalendar from "@/components/ui/DateCalendar";
import DateTimeField from "@/components/ui/DateTimeField";
import { fieldClasses, FieldShell } from "@/components/ui/field";
import FieldAction from "@/components/ui/FieldAction";
import OneTimeCodeInput from "@/components/ui/OneTimeCodeInput";
import { OnDark } from "./_dark";
import { Rows } from "./_rows";

export default { title: "Special fields" };
const PLACES = [
  { key: "home", id: "story-home", label: "אצלנו", hint: "הכתובת של בית העסק" },
  { key: "other", id: "story-other", label: "במקום אחר" },
  { key: "zoom", id: "story-zoom", label: "אונליין", disabled: true },
];
const day = (/** @type {number} */ n) => new Date(2026, 11, n);

/** @param {{ id: string, startOpen?: boolean, start?: string, error?: string }} props */
function Place({ id, startOpen = false, start = "", error }) {
  const [open, setOpen] = useState(startOpen);
  const [value, setValue] = useState(start);
  const options = PLACES.map((place) => ({ ...place, id: `${id}-${place.key}` }));
  return <ChoiceDisclosure id={id} legend="איפה זה קורה" required options={options} value={value} onChange={setValue} summary={options.find((o) => o.key === value) ?? null} placeholder="בחירת מקום" open={open} onOpenChange={setOpen} error={error} />;
}
export const Choice = {
  render: () => (
    <Rows states={{
      "nothing chosen": <Place id="story-place" />,
      chosen: <Place id="story-place-chosen" start="home" />,
      open: <Place id="story-place-open" start="home" startOpen />,
      error: <Place id="story-place-error" error="יש לבחור מקום" />,
    }} />
  ),
};

function Moment({ start = "" }) {
  const [value, setValue] = useState(start);
  return <DateTimeField label="מתי" ariaLabel="שעת התחלה" value={value} onChange={setValue} required helperText="לפי שעון ישראל" />;
}
function Calendar() {
  const [chosen, setChosen] = useState(/** @type {Date | undefined} */ (day(24)));
  return <DateCalendar selected={chosen} onSelect={setChosen} minDate={day(10)} maxDate={day(28)} />;
}
export const WhenItIs = {
  render: () => (
    <Rows states={{ empty: <Moment />, filled: <Moment start="2026-12-24T18:30" />, "the open calendar": <Calendar /> }} />
  ),
};

function Mail({ id, onDark = false, loading = false, start = "" }) {
  const [value, setValue] = useState(start);
  return <FieldAction id={id} type="email" label="המייל שלך" action="הרשמה" onDark={onDark} loading={loading} value={value} onChange={(/** @type {any} */ e) => setValue(e.target.value)} clear={{ label: "ניקוי", onClear: () => setValue("") }} />;
}
function Code({ start = "", ...rest }) {
  const [code, setCode] = useState(start);
  return <OneTimeCodeInput label="הקוד שקיבלת" value={code} onChange={setCode} {...rest} />;
}
export const OneField = {
  render: () => (
    <Rows states={{
      "field and button": <Mail id="story-mail" />,
      "field and button, filled": <Mail id="story-mail-full" start="ruth@example.com" />,
      "field and button, working": <Mail id="story-mail-busy" start="ruth@example.com" loading />,
      "field and button, on dark": <OnDark><Mail id="story-mail-dark" onDark /></OnDark>,
      code: <Code />,
      "code, wrong": <Code start="123456" error="הקוד לא נכון" />,
      "a field of its own": <FieldShell id="story-own" label="כמות" required message="בין 1 ל-20" describedById="story-own-hint"><input id="story-own" aria-describedby="story-own-hint" className={fieldClasses()} defaultValue="3" /></FieldShell>,
      "a field of its own, wrong": <FieldShell id="story-own-bad" label="כמות" invalid message="בין 1 ל-20" describedById="story-own-bad-hint"><input id="story-own-bad" aria-invalid aria-describedby="story-own-bad-hint" className={fieldClasses({ invalid: true })} defaultValue="0" /></FieldShell>,
    }} />
  ),
};
