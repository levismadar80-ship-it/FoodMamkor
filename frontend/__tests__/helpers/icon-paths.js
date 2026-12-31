import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/** The drawing of a Phosphor icon, to tell which icon a part of the screen shows. */
export const iconPaths = (Icon) => {
  const drawn = renderToStaticMarkup(createElement(Icon)).match(/<path.*<\/path>/)?.[0];
  if (!drawn) throw new Error("iconPaths: the icon draws no path");
  return drawn;
};
