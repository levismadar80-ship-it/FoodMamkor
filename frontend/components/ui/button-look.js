// @ts-check
/**
 * The button's classes, apart from ui/Button because that file is a client
 * module: a server page that calls a function from it fails the build
 * (23/12/2026, ClosingCtaBand). A client file may import buttonLook from either.
 * Guard: __tests__/ButtonLookServer.test.js.
 */
const VARIANT_CLASSES = {
  primary:
    "bg-action-primary hover:bg-action-primary-hover active:bg-action-primary-hover text-white border border-transparent",
  secondary:
    "bg-primary/10 hover:bg-primary/20 active:bg-primary/25 text-primary-dark border border-transparent",
  // A way to contact a business (28/12/2026). Opaque, because on a phone it
  // floats over photos; from green-300, because a tint of `primary` this light
  // comes out grey and reads as a disabled button. Mixed with the surface, not
  // with white: at night white stayed white under pale words (1.5:1).
  // `contact-look` (globals.css) turns the words light there.
  contact:
    "contact-look bg-[color-mix(in_srgb,theme(colors.green-300)_35%,rgb(var(--color-surface)))] hover:bg-[color-mix(in_srgb,theme(colors.green-300)_48%,rgb(var(--color-surface)))] active:bg-[color-mix(in_srgb,theme(colors.green-300)_56%,rgb(var(--color-surface)))] text-primary-dark border border-transparent",
  // White with a thin line (Sapir 1/1/2027; beige before it, a green outline
  // before that). `.quiet-fill` (app/globals.css) draws the fill and the line.
  outlined:
    "quiet-fill text-text border border-transparent",
  ghost:
    "bg-transparent hover:bg-primary/5 active:bg-primary/10 text-text border border-transparent",
  text:
    "bg-transparent text-primary hover:text-primary-dark active:text-primary-dark border border-transparent",
  // 22/12/2026: a filled cream pill on a brand-green band (the closing call).
  onDark:
    "bg-background hover:bg-background/90 active:bg-background/80 text-primary border border-transparent",
  // MEH-1687 phase 6: destructive actions (delete, reject, block). ADR-038 tokens.
  danger:
    "bg-danger-600 hover:bg-danger-700 active:bg-danger-700 text-white border border-transparent",
  // A destructive action beside another choice: red, and not the loudest button.
  dangerOutlined:
    "bg-transparent hover:bg-danger-50 active:bg-danger-100 text-danger-600 border border-danger-300",
};

const SIZE_CLASSES = {
  // MEH-1103: md is primary interactive text → 16px default per DESIGN.md
  // "Interactive sizing minimums"; sm stays text-sm (14px floor for compact
  // controls). Geometry (min-h/px/radius) untouched — MEH-1073 T2 overlap.
  sm: "min-h-touch px-3 text-sm gap-1.5",
  md: "min-h-touch px-5 text-base gap-2",
  lg: "min-h-[48px] px-6 text-base gap-2",
  // The one call of a page that asks a business to join (components/join/join-cta.js).
  xl: "min-h-[52px] px-10 text-lg gap-2",
};

/**
 * The pill look, for a link that looks like a button (an <a> cannot be a
 * <button>; first use MEH-3895 ui/PrepayButton). One owner of the classes.
 * @param {string} [variant]
 * @param {string} [size]
 */
export function buttonLook(variant = "primary", size = "md") {
  return [
    "inline-flex items-center justify-center rounded-full font-medium",
    "press transition-[color,background-color,border-color,opacity,scale] duration-fast ease-quart focus-ring",
    VARIANT_CLASSES[variant] || VARIANT_CLASSES.primary,
    SIZE_CLASSES[size] || SIZE_CLASSES.md,
  ].join(" ");
}

const ROUND = {
  primary: "bg-primary text-white hover:bg-primary-dark",
  outlined: "border border-border bg-surface text-primary hover:bg-green-50",
};

/**
 * A round button that holds an icon alone: send, call, a control over a map.
 * 44px everywhere; the name is the caller's (ui/IconButton `label`).
 * @param {keyof typeof ROUND} [variant]
 */
export const roundLook = (variant = "outlined") =>
  `grid size-touch shrink-0 place-items-center rounded-full transition disabled:opacity-50 aria-disabled:opacity-50 focus-ring ${ROUND[variant]}`;

// The stories draw every key, so a new look shows up there by itself.
export { VARIANT_CLASSES as BUTTON_VARIANTS, SIZE_CLASSES as BUTTON_SIZES };
