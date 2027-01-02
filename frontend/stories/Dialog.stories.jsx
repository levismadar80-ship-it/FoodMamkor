import { useEffect } from "react";
import { Button, Heading } from "@/components/ui";
import Dialog from "@/components/ui/Dialog";
import DialogFooter from "@/components/ui/DialogFooter";
import { useAskFirst } from "@/components/ui/use-ask-first";

export default { title: "Dialog" };
const content = (
  <>
    <Heading size={3} id="story-dialog-title">מחיקת מוצר</Heading>
    <p>אי אפשר לשחזר את המוצר אחרי המחיקה.</p>
    <Button>מחיקה</Button>
  </>
);
export const Window = { render: () => <Dialog labelledBy="story-dialog-title" onClose={() => {}}>{content}</Dialog> };
export const PhoneSheet = { render: () => <Dialog labelledBy="story-dialog-title" mobileSheet onClose={() => {}}>{content}</Dialog> };
export const LongForm = {
  render: () => (
    <Dialog labelledBy="story-dialog-title" mobileSheet onClose={() => {}}>
      <Heading size={3} id="story-dialog-title">פרטי ההזמנה</Heading>
      {Array.from({ length: 30 }, (_, i) => <p key={i}>שורה {i + 1}</p>)}
      <DialogFooter><Button className="w-full">שליחה</Button></DialogFooter>
    </Dialog>
  ),
};

function Asked() {
  const { ask, question } = useAskFirst();
  useEffect(() => {
    ask({ title: "למחוק את לחם המחמצת?", body: "אי אפשר לשחזר את המוצר אחרי המחיקה.", confirm: "מחיקה", run: () => {} });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- asked once, as the story opens
  return question;
}
export const AQuestionFirst = { render: () => <Asked /> };
