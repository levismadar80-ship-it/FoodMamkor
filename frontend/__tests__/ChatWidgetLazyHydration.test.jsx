// MEH-4300: a tap on a link before the chat's boundary hydrates moves the path
// under it. The server drew the page she left (no chat on the dashboard); the
// hydration must not draw the page she went to, or React throws #418.
import { act } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";

const path = vi.hoisted(() => ({ now: "" }));
vi.mock("@/i18n/navigation", () => ({ usePathname: () => path.now }));
// eslint-disable-next-line design-system/no-html-button -- a test double, not a control on the site
vi.mock("next/dynamic", () => ({ default: () => () => <button type="button">chat</button> }));

import ChatWidgetLazy from "@/components/ChatWidgetLazy";

it.each([
  ["/producer/dashboard/edit", "/cart", 1],
  ["/cart", "/map", 0],
  ["/cart", "/producer/dashboard", 0],
  ["/cart", "/cart", 1],
])("server drew %s, hydrated on %s: no mismatch, %i chat", async (from, to, chats) => {
  const box = document.createElement("div");
  document.body.append(box);
  path.now = from;
  box.innerHTML = renderToString(<ChatWidgetLazy />);
  path.now = to;
  vi.spyOn(window, "matchMedia").mockImplementation((query) => ({ matches: true, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const onRecoverableError = vi.fn();
  await act(async () => {
    hydrateRoot(box, <ChatWidgetLazy />, { onRecoverableError });
  });
  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(box.querySelectorAll("button")).toHaveLength(chats);
});
