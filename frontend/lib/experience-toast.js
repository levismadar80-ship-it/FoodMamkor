// @ts-check
/**
 * Module:   experience-toast
 * Purpose:  Which `experiences.new` line follows a save of an approved
 *           workshop: it is on the site only when its host's business is.
 * Does NOT: decide visibility (backend routers/experiences.py::_is_public).
 * Related:  the owner's new and edit pages, AdminBusinessExperiencesPanel.jsx
 * History:  MEH-4467 (creation)
 */

/**
 * The server names the host's business only while that business is public.
 * @param {{ host?: { producer_id?: string | null } | null } | null | undefined} saved
 * @returns {"toast_published" | "toast_waiting"}
 */
export function publishedToastKey(saved) {
  return saved?.host?.producer_id ? "toast_published" : "toast_waiting";
}
