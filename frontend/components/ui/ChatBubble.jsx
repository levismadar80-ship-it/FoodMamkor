// @ts-check
/**
 * Module:   ChatBubble
 * Purpose:  One message of a chat: mine in the brand green, theirs on the light
 *           green. The site's assistant, the owner's, and the samples of a chat
 *           on the pages for businesses.
 * Does NOT: hold the list, the side it stands on, or the words.
 * Related:  components/ChatWidget.jsx · components/owner-assistant/OwnerAssistantPanel.jsx
 * History:  MEH-4821 (creation: four bubbles, three corners).
 */
import { surfaceLook } from "./surface-look";

/** @param {{ as?: import("react").ElementType, mine?: boolean, className?: string, children?: import("react").ReactNode, [key: string]: unknown }} props */
export default function ChatBubble({ as: Tag = "div", mine = false, className = "", children, ...rest }) {
  return <Tag className={`w-fit max-w-[85%] px-3.5 py-2.5 leading-relaxed ${surfaceLook(mine ? "solid" : "green", "card", "none")} ${className}`.trim()} {...rest}>{children}</Tag>;
}
