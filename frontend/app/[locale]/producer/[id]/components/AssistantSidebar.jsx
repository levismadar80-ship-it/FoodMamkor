// @ts-check
import BusinessChatPrompt from "./BusinessChatPrompt";
import { SIDE_CARD_STICKY } from "@/components/ui/side-card";
import { signatureProductOf } from "@/lib/signature-product";

/**
 * The desktop's side column beside the sections: the AI assistant box, seen on
 * the first screen (Sapir 16/12). Below lg the box is under «שאלות נפוצות»
 * (BusinessQuestions). The contact card that stood above it moved into the
 * business card over the photo (Sapir 28/12). ProducerDetail draws the column
 * only when there is a box to show.
 */
/** @param {{ producer: any }} props */
export default function AssistantSidebar({ producer }) {
  return (
    <aside className="hidden lg:block lg:mt-6" data-testid="assistant-sidebar">
      <div className={SIDE_CARD_STICKY}>
        <BusinessChatPrompt producer={producer} signatureProduct={signatureProductOf(producer)} className="" />
      </div>
    </aside>
  );
}
