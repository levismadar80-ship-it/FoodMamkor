// @ts-check
import { Fragment } from "react";
/** One labelled line per state. Inline styles: Tailwind does not scan this folder. */
export function Rows({ states }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 24, maxWidth: 640 }}>
      {Object.entries(states).map(([name, part]) => (
        <div key={name} data-state={name} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 6, justifyItems: "start" }}>
          <small dir="ltr">{name}</small>
          <div data-testid="story-part" style={{ width: "100%" }}>{part}</div>
        </div>
      ))}
    </div>
  );
}

/**
 * One row for every key of a part's own list of looks, so the list is written once, in the part.
 * @param {string} name @param {object} looks @param {(look: any) => import("react").ReactNode} draw
 */
export const each = (name, looks, draw) => Object.fromEntries(Object.keys(looks).map((look) => [`${name} ${look}`.trim(), <Fragment key={look}>{draw(look)}</Fragment>]));
