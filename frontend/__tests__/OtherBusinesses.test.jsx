import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

// MEH-2592: the similar / nearby rows moved out of ProducerSections into one
// band at the page end. These are the gates they carried there (MEH-102: ≥ 3
// similar; MEH-1146 chunk C: ≥ 4 nearby), now on the band, plus the band's own
// rule: no row → no band.

vi.mock("next-intl", () => ({ useTranslations: () => (key, values) => (values ? `${key} ${JSON.stringify(values)}` : key) }));
vi.mock("@/components/ProducerCard", () => ({
  default: ({ producer, referrer, statedCategory }) => <div data-testid={`card-${referrer}`} data-stated={String(statedCategory)}>{producer.id}</div>,
}));
vi.mock("@/components/FadeInSection", () => ({
  default: ({ children, as: _as, ...rest }) => <section {...rest}>{children}</section>,
  REVEAL_PRESET: {},
}));

import he from "@/messages/he.json";
import OtherBusinesses from "@/app/[locale]/producer/[id]/components/OtherBusinesses";

const list = (prefix, n) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}` }));
const producer = { id: 1, categories: [{ id: 1, name: "ירקות" }] };

describe("OtherBusinesses (MEH-2592)", () => {
  it("0 rows: renders no band at all", () => {
    const { container } = render(
      <OtherBusinesses producer={producer} similarProducers={list("s", 2)} nearbyProducers={list("n", 3)} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("1 row (nearby only, at the minimum of 4): band with that row only", () => {
    render(<OtherBusinesses producer={producer} similarProducers={[]} nearbyProducers={list("n", 4)} />);
    expect(screen.getByTestId("other-businesses")).toBeInTheDocument();
    expect(screen.getByText("producer.detail.sections.nearby.heading")).toBeInTheDocument();
    expect(screen.queryByText("producer.detail.sections.similar.heading")).toBeNull();
    expect(screen.getAllByTestId("card-nearby")).toHaveLength(4);
  });

  it("1 row (similar only, at the minimum of 3): band with that row only", () => {
    render(<OtherBusinesses producer={producer} similarProducers={list("s", 3)} nearbyProducers={[]} />);
    expect(screen.getByText("producer.detail.sections.similar.heading")).toBeInTheDocument();
    expect(screen.queryByText("producer.detail.sections.nearby.heading")).toBeNull();
    expect(screen.getAllByTestId("card-similar")).toHaveLength(3);
  });

  it("the cards leave out the category only when the line above names it", () => {
    const { unmount } = render(<OtherBusinesses producer={producer} similarProducers={list("s", 3)} nearbyProducers={list("n", 1)} />);
    for (const card of screen.getAllByTestId(/^card-/)) expect(card).toHaveAttribute("data-stated", "1");
    unmount();
    render(<OtherBusinesses producer={producer} similarProducers={[]} nearbyProducers={list("n", 4)} />);
    for (const card of screen.getAllByTestId("card-nearby")) expect(card).toHaveAttribute("data-stated", "undefined");
  });

  // The similar read filters by category only, so the line under the heading
  // may not say «בסביבה». The town appears only when the fill put its cards there.
  it("similar only: the line names the category and claims no area", () => {
    render(<OtherBusinesses producer={{ ...producer, city: "כפר נטר" }} similarProducers={list("s", 3)} nearbyProducers={[]} />);
    expect(screen.getByText("ירקות")).toBeInTheDocument();
    expect(screen.queryByText(/category_and_city/)).toBeNull();
    expect(he.producer.detail.sections.similar).not.toHaveProperty("in_area");
  });

  it("similar and nearby: the line adds the town the other cards come from", () => {
    render(<OtherBusinesses producer={{ ...producer, city: "כפר נטר" }} similarProducers={list("s", 3)} nearbyProducers={list("n", 1)} />);
    expect(
      screen.getByText('producer.detail.sections.similar.category_and_city {"category":"ירקות","city":"כפר נטר"}'),
    ).toBeInTheDocument();
  });

  // Design pass 10/12 (Sapir: «רצועה אחת במקום שתיים»): one row.
  it("similar and nearby: ONE row, similar cards first, filled from the area up to 6", () => {
    render(<OtherBusinesses producer={producer} similarProducers={list("s", 3)} nearbyProducers={list("n", 9)} />);
    const band = screen.getByTestId("other-businesses");
    expect(within(band).getAllByRole("heading")).toHaveLength(1);
    expect(screen.getByText("producer.detail.sections.similar.heading")).toBeInTheDocument();
    expect(screen.queryByText("producer.detail.sections.nearby.heading")).toBeNull();
    const ids = within(band).getAllByTestId(/^card-/).map((el) => el.textContent);
    expect(ids).toEqual(["s0", "s1", "s2", "n0", "n1", "n2"]);
    expect(screen.getAllByTestId("card-nearby")).toHaveLength(3);
  });

  it("a similar card is never repeated by the area fill", () => {
    const similar = list("s", 3);
    render(
      <OtherBusinesses
        producer={producer}
        similarProducers={similar}
        nearbyProducers={[...similar, ...list("n", 4)]}
      />,
    );
    const ids = within(screen.getByTestId("other-businesses")).getAllByTestId(/^card-/).map((el) => el.textContent);
    expect(ids).toEqual(["s0", "s1", "s2", "n0", "n1", "n2"]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("nearby only: at most 6 cards under the area heading", () => {
    render(<OtherBusinesses producer={producer} similarProducers={[]} nearbyProducers={list("n", 9)} />);
    expect(screen.getAllByTestId("card-nearby")).toHaveLength(6);
    expect(screen.getByText("producer.detail.sections.nearby.heading")).toBeInTheDocument();
  });
});
