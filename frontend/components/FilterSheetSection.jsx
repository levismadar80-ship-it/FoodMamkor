// @ts-check

/** A shared heading and rhythm for optional sections inside filter sheets. */
export default function FilterSheetSection({ title, children }) {
  return (
    <section className="space-y-2 py-2">
      {title && <h3 className="text-sm font-medium text-text">{title}</h3>}
      {children}
    </section>
  );
}
