// @ts-check
import { useLayoutEffect } from "react";
import { NextIntlClientProvider } from "next-intl";
import "../app/globals.css";
import { FONT_VARIABLES } from "../app/fonts";
import he from "../messages/he.json";
import en from "../messages/en.json";

const MESSAGES = { he, en };

/** What app/[locale]/layout.js puts on <html> and <body>: language, direction, fonts, dark mode, page colour. */
function Page({ locale, theme, children }) {
  useLayoutEffect(() => {
    const html = document.documentElement;
    html.lang = locale;
    html.dir = locale === "he" ? "rtl" : "ltr";
    html.classList.add(...FONT_VARIABLES.split(" "));
    if (theme === "dark") html.dataset.theme = "dark";
    else delete html.dataset.theme;
    document.body.classList.add("font-body-md", "bg-background", "text-text");
  }, [locale, theme]);
  return (
    <NextIntlClientProvider locale={locale} messages={MESSAGES[locale]} timeZone="Asia/Jerusalem">
      {children}
    </NextIntlClientProvider>
  );
}

export default {
  parameters: {
    nextjs: { appDirectory: true },
    viewport: { options: { phone: { name: "Phone 375", styles: { width: "375px", height: "812px" } }, computer: { name: "Computer 1440", styles: { width: "1440px", height: "900px" } } } },
    a11y: { test: "error" },
  },
  globalTypes: {
    locale: { toolbar: { icon: "globe", items: [{ value: "he", title: "עברית" }, { value: "en", title: "English" }] } },
    theme: { toolbar: { icon: "mirror", items: ["light", "dark"] } },
  },
  initialGlobals: { locale: "he", theme: "light" },
  decorators: [(Story, { globals }) => <Page locale={globals.locale} theme={globals.theme}><Story /></Page>],
};
