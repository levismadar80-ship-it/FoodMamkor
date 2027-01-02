// @ts-check
"use client";
/**
 * Module:   AssistantSubject
 * Purpose:  Lets a server page say what it is about to the site assistant
 *           (MEH-4821). A client page calls useAssistantSubject itself.
 * Does NOT: draw anything.
 * Related:  lib/assistant-subject.js; the organizer page, components/GuideArticle.jsx
 *           and the /join guide pages (mount).
 */
import { useAssistantSubject } from "@/lib/assistant-subject";

/** @param {{ subject: import("@/lib/assistant-subject").AssistantSubject }} props */
export default function AssistantSubject({ subject }) {
  useAssistantSubject(subject);
  return null;
}
