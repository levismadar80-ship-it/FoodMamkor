// @ts-check
"use client";

import { MARKET } from "@/lib/site-region";  // MEH-4468: the market's currency sign
import { notFound } from "next/navigation";
import { MagnifyingGlass, Heart, ArrowRight, Leaf } from "@phosphor-icons/react";
import { Button, Input, Card, Badge, Heading, Link } from "@/components/ui";
import ShowMore from "@/components/ui/ShowMore";
import PasswordField from "@/components/ui/PasswordField";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import TimeOfDaySelect from "@/components/ui/TimeOfDaySelect";
import DateField from "@/components/ui/DateField";
import { useState } from "react";
import { useTranslations } from "next-intl";

/**
 * /dev/components — Storybook-style gallery for the MEH-602 atomic layer.
 *
 * DEV-GATED: returns 404 in production (`process.env.NODE_ENV === "production"`).
 * Not linked from anywhere — reachable only by typing the URL in dev/preview.
 * This page exists to eyeball every variant in one place; it is NOT shipped UI.
 *
 * MEH-1617: the hardcoded Hebrew labels and placeholders below are DELIBERATELY
 * not translated — this is an internal showcase, never user-facing, so the demo
 * strings are fixtures rather than copy. `app/[locale]/dev/**` is therefore an
 * entry on the i18n-lint allowlist (MEH-1618); do not "fix" these by moving
 * them into messages/, and do not delete the allowlist entry.
 */

const BUTTON_VARIANTS = ["primary", "secondary", "outlined", "ghost", "text"];
const BUTTON_SIZES = ["sm", "md", "lg"];
const BADGE_VARIANTS = ["primary", "accent", "secondary", "muted"];
const HEADING_VARIANTS = ["editorial", "hero", "sans"];
const LINK_VARIANTS = ["default", "muted", "accent", "nav"];

function Section({ title, children }) {
  return (
    <section className="flex flex-col gap-4 border-b border-border pb-10">
      <Heading level={2} variant="sans" className="text-headline-md">
        {title}
      </Heading>
      {children}
    </section>
  );
}

function Swatch({ label, children }) {
  return (
    <div className="flex flex-col items-start gap-2">
      <span className="text-2xs text-fg-muted">{label}</span>
      {children}
    </div>
  );
}

const SAVE_STEPS = ["idle", "working", "saved"];

function DevSave() {
  const [step, setStep] = useState(0);
  const next = () => setStep((step + 1) % SAVE_STEPS.length);
  return (
    <div className="flex flex-wrap items-center gap-3" data-testid="dev-save" data-step={SAVE_STEPS[step]}>
      <Button variant="ghost" size="sm" onClick={next}>next</Button>
      {["Save", "Save contact details"].map((label) => (
        <Button key={label} size="sm" loading={step === 1} saved={step === 2} savedText="Saved">{label}</Button>
      ))}
      <Button variant="outlined" loading={step === 1} leadingIcon={<MagnifyingGlass size={16} />}>Find</Button>
      <Button variant="outlined" size="sm" loading={step === 1} loadingText="Reading the menu…">Choose a file</Button>
    </div>
  );
}

export default function DevComponentsPage() {
  const t = useTranslations();
  if (process.env.NODE_ENV === "production") notFound();

  return (
    <div className="mx-auto max-w-[1100px] px-5 py-12 flex flex-col gap-12">
      <header className="flex flex-col gap-2">
        <Heading level={1} variant="hero">
          Atomic components
        </Heading>
        <p className="text-body-md text-fg-muted">
          MEH-602 · גלריית וריאנטים — דף פיתוח בלבד (404 ב-production)
        </p>
      </header>

      <Section title="Button">
        <div className="flex flex-col gap-6">
          {BUTTON_SIZES.map((size) => (
            <Swatch key={size} label={`size: ${size}`}>
              <div className="flex flex-wrap items-center gap-3">
                {BUTTON_VARIANTS.map((variant) => (
                  <Button key={variant} variant={variant} size={size}>
                    {variant}
                  </Button>
                ))}
              </div>
            </Swatch>
          ))}
          <Swatch label="states + icon slots">
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="primary" leadingIcon={<MagnifyingGlass size={18} weight="bold" />}>
                חיפוש
              </Button>
              {/* Directional glyph pre-mirrored for RTL via scale-x — see Button JSDoc. */}
              <Button
                variant="outlined"
                trailingIcon={<ArrowRight size={18} weight="bold" className="scale-x-[-1]" />}
              >
                המשך
              </Button>
              <Button variant="primary" disabled>
                disabled
              </Button>
              <Button variant="primary" loading>
                שמירה
              </Button>
            </div>
          </Swatch>
          {/* Sapir 23/12/2026: one width through idle, working and saved. Click to run it. */}
          <Swatch label="save: idle → working → saved">
            <DevSave />
          </Swatch>
        </div>
      </Section>

      {/* MEH-3052: the one "show more" control — block ends a list, inline sits in a box. */}
      <Section title="ShowMore">
        <div className="flex flex-col gap-6">
          <Swatch label='size: block'>
            <ShowMore onClick={() => {}} label={t("reviews.show_all", { count: 12 })} />
          </Swatch>
          <Swatch label="size: inline (closed / open)">
            <div className="flex flex-wrap items-center gap-6">
              <ShowMore size="inline" expanded={false} onClick={() => {}} label={t("group_buys.delivery.show_all_cities", { count: 6 })} />
              <ShowMore size="inline" expanded onClick={() => {}} label={t("group_buys.delivery.show_less")} />
            </div>
          </Swatch>
        </div>
      </Section>

      <Section title="Input">
        <div className="grid gap-5 sm:grid-cols-2 max-w-[640px]">
          <Input type="text" label="שם" placeholder="שם מלא" helperText="כפי שיופיע בפרופיל" />
          <Input type="email" label="מייל" placeholder="you@example.com" />
          <Input type="search" label="חיפוש" placeholder="מה בא לך לאכול?" />
          <Input type="text" label="שדה שגוי" defaultValue="??" error="יש להזין לפחות 3 אותיות" />
          {/* eslint-disable-next-line design-system/no-readonly-or-disabled-inputs -- the primitive gallery shows the disabled state on purpose */}
          <Input type="text" label="מושבת" placeholder="לא ניתן לעריכה" disabled />
          {/* MEH-3136: compact sizes, the inline form, Select and Textarea. */}
          <Input size="sm" type="text" label="Small field (sm)" placeholder="Product name" />
          <Input size="sm" type="text" label="Small field, invalid" defaultValue="?" error="At least 3 letters" />
          <div className="flex items-center gap-2">
            <DevTimeRange />
            <Input inline size="xs" type="number" aria-label="Quantity" className="w-20" defaultValue="3" />
          </div>
          {/* MEH-3958: the shared date field, empty and with a day. */}
          <DevDates />
          <Select label="Region" defaultValue="center" helperText="Pick one">
            <option value="north">North</option>
            <option value="center">Centre</option>
          </Select>
          <div className="flex items-center gap-2">
            <Select inline size="xs" aria-label="Quantity" defaultValue="3">
              <option value="3">3</option>
              <option value="12">12</option>
            </Select>
            <Select inline size="xs" aria-label="English field" dir="ltr" defaultValue="a">
              <option value="a">English</option>
            </Select>
          </div>
          {/* MEH-3141: current / repeat password with the eye toggle. */}
          <PasswordField label="Current password" required showLabel="Show password" hideLabel="Hide password" />
          <PasswordField label="Repeat password" defaultValue="abc" error="Passwords do not match" showLabel="Show password" hideLabel="Hide password" />
          <Textarea label="Note" placeholder="A few words" helperText="Up to 300 characters" />
          <Textarea label="Note, invalid" defaultValue="…" error="Too long" />
          {/* MEH-1128 D1: startAdornment (currency + icon) and success state. */}
          <Input type="number" dir="ltr" className="text-end" label="מחיר" placeholder="49" startAdornment={MARKET.currencySymbol} />
          <Input type="search" label="יישוב" placeholder="חפשו עיר…" startAdornment={<MagnifyingGlass size={16} aria-hidden="true" />} />
          <Input type="text" label="שדה תקין" defaultValue="רות לוי" success successText="נראה מצוין" />
          <Input type="text" label="תקין בלי הודעה" defaultValue="זכרון יעקב" success helperText="ה-helper נשאר" />
        </div>
      </Section>

      <Section title="Badge">
        <div className="flex flex-col gap-6">
          <Swatch label="variants (size: md)">
            <div className="flex flex-wrap items-center gap-2">
              {BADGE_VARIANTS.map((variant) => (
                <Badge key={variant} variant={variant}>
                  {variant}
                </Badge>
              ))}
            </div>
          </Swatch>
          <Swatch label="size: sm + tooltip">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="primary" size="sm">
                מאומת
              </Badge>
              <Badge variant="muted" size="sm" tooltip="בית העסק מחזיק בתעודת אורגני בתוקף.">
                אורגני
              </Badge>
            </div>
          </Swatch>
        </div>
      </Section>

      <Section title="Card">
        <div className="grid gap-5 sm:grid-cols-3">
          {[
            { variant: "default", active: false, label: "default" },
            { variant: "flat", active: false, label: "flat" },
            { variant: "default", active: true, label: "active" },
          ].map((c) => (
            <Card
              key={c.label}
              variant={c.variant}
              active={c.active}
              href="/dev/components"
              media={
                <div className="relative w-full aspect-[4/3] bg-background flex items-center justify-center">
                  <Leaf size={32} weight="regular" className="text-primary/70" aria-hidden="true" />
                </div>
              }
              overlay={
                <div className="absolute bottom-3 start-3 z-dev-badge">
                  <Badge variant="primary" size="sm">
                    {c.label}
                  </Badge>
                </div>
              }
              footer={
                <>
                  {/* MEH-1140: keeps the gallery honest to the price canon (amount then ₪) */}
                  <span className="text-sm font-semibold text-accent">{"45\u00A0"}{MARKET.currencySymbol}</span>
                  <Heart size={18} weight="regular" className="text-primary" aria-hidden="true" />
                </>
              }
            >
              <p className="text-2xs text-fg-muted">קטגוריה</p>
              <Heading level={3} variant="editorial" className="text-xl hover:text-primary">
                שם בית העסק
              </Heading>
              <p className="text-sm text-text/85 line-clamp-1">תיאור קצר של מה שהעסק מציע.</p>
            </Card>
          ))}
        </div>
      </Section>

      <Section title="Heading">
        <div className="flex flex-col gap-4">
          {HEADING_VARIANTS.map((variant) => (
            <Swatch key={variant} label={`variant: ${variant}`}>
              <Heading level={2} variant={variant}>
                מהמקור — טעם של בית
              </Heading>
            </Swatch>
          ))}
        </div>
      </Section>

      <Section title="Link">
        <div className="flex flex-wrap items-center gap-6">
          {LINK_VARIANTS.map((variant) => (
            <Link
              key={variant}
              href="/dev/components"
              variant={variant}
              active={variant === "nav"}
            >
              {variant}
            </Link>
          ))}
        </div>
      </Section>
    </div>
  );
}

/** MEH-3955: the clock-time field, 24-hour (was <Input type="time">). */
function DevTimeRange() {
  const [from, setFrom] = useState("08:00");
  const [until, setUntil] = useState("14:00");
  return (
    <>
      <TimeOfDaySelect ariaLabel="From" value={from} onChange={setFrom} className="w-36" />
      <TimeOfDaySelect ariaLabel="Until" value={until} onChange={setUntil} className="w-36" />
    </>
  );
}

/** MEH-3958: the date field, empty and filled (was <Input type="date">). */
function DevDates() {
  const t = useTranslations("rescue.schedule");
  const [opening, setOpening] = useState("");
  const [until, setUntil] = useState("2026-12-24");
  return (
    <>
      <DateField label={t("holiday_from")} value={opening} onChange={setOpening} testId="dev-date-empty" />
      <DateField label={t("holiday_to")} required min="2026-12-01" max="2027-03-01" value={until} onChange={setUntil} testId="dev-date-filled" />
    </>
  );
}
