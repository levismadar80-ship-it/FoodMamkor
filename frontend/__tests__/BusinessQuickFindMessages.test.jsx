import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import en from "@/messages/en.json";
import { rootClientMessages } from "@/lib/client-messages";
import BusinessQuickFind from "@/app/[locale]/producer/[id]/components/BusinessQuickFind";

vi.mock("@/i18n/navigation", () => ({ usePathname: () => "/my-bakery" }));

// The finder is drawn inside the site header's search sheet, which has only
// the root messages, not the business page's. Reading a page namespace there
// showed visitors the raw key «opening_hours.heading» (23/12).
it.each([["he", he], ["en", en]])("every section name is real text with the header's own messages (%s)", (locale, messages) => {
  const onError = vi.fn();
  render(
    <NextIntlClientProvider locale={locale} messages={rootClientMessages(messages)} onError={onError}>
      <BusinessQuickFind producer={{ id: "my", name: "המאפייה", products: [] }} prompts={[]}
        flags={{ delivery: true, location: true, hours: true, products: true, about: true }}
        pageLabels={{ hours: messages.opening_hours.heading, clear: messages.producer.detail.sections.products.search_clear }}
        onProduct={vi.fn()} onAsk={vi.fn()} onSection={vi.fn()} searchSite={vi.fn()} />
    </NextIntlClientProvider>,
  );
  expect(screen.getByRole("button", { name: messages.opening_hours.heading })).toBeVisible();
  // The clear button is drawn only once something is typed.
  fireEvent.change(screen.getByTestId("business-find-input"), { target: { value: "x" } });
  expect(screen.getByRole("button", { name: messages.producer.detail.sections.products.search_clear })).toBeVisible();
  expect(onError).not.toHaveBeenCalled();
});
