// @ts-check
/**
 * AssistantQuestions — the questions the AI assistant offers to tap.
 *
 * One look in all three places they show: the business page
 * (BusinessChatPrompt), the open panel before the first question (ChatWidget)
 * and under an answer (BusinessChatAfterAnswer). Before 26/12 the page had
 * pills and the panel had full-width green rows for the same questions.
 *
 * Every question is shown whole, on as many lines as it takes: a sideways row
 * cut the next one at the edge (Sapir 26/12). The group has a name for screen
 * readers, and a pill reacts to the pointer and to a press.
 *
 * `onPage`: the pills sit on the page's cream (the panel), so they are white
 * with a thin line; on a white card they are cream with none.
 *
 * Does NOT: choose the questions (lib/business-chat-prompts.js) or send them.
 */
import Pressable from "@/components/ui/Pressable";

/**
 * @param {{
 *   questions: { id: string, label: string }[],
 *   onAsk: (label: string, id: string) => void,
 *   onPage?: boolean,
 *   opensDialog?: boolean,
 *   className?: string,
 *   "aria-label"?: string,
 *   "aria-labelledby"?: string,
 *   "data-testid"?: string,
 * }} props
 */
export default function AssistantQuestions({ questions, onAsk, onPage = false, opensDialog = false, className = "", ...group }) {
  if (questions.length === 0) return null;
  const fill = onPage ? "border border-border bg-surface-card hover:bg-background-alt" : "bg-background hover:bg-background-alt";
  return (
    <ul {...group} className={`flex flex-wrap gap-2 ${className}`}>
      {questions.map(({ id, label }) => (
        <li key={id} className="max-w-full">
          <Pressable
            type="button"
            aria-haspopup={opensDialog ? "dialog" : undefined}
            onClick={() => onAsk(label, id)}
            className={`inline-flex min-h-touch items-center rounded-lg px-3.5 py-1.5 text-start text-sm text-text press transition focus-visible:ring-2 focus-visible:ring-primary ${fill}`}
          >
            {label}
          </Pressable>
        </li>
      ))}
    </ul>
  );
}
