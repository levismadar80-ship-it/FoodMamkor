// @ts-check

/**
 * MEH-4338: the scroll target of a navigation into /events or /experiences.
 *
 * Next's App Router scrolls a navigation to the first DOM node of the page
 * segment that changed (layout-router, InnerScrollAndFocusHandler). The hub is
 * rendered by the shared (whats-on) layout, so the pages had no node of their
 * own and Next did not scroll at all: a visitor who tapped «לכל מה שקורה» low on
 * the home page kept that offset and landed on the hub's footer.
 *
 * A full-width, zero-height block: Next skips a node whose rect is all zeros
 * or that is fixed/sticky, and this one is neither. It takes no room.
 */
export default function HubTop() {
  return <div aria-hidden="true" data-testid="hub-top" />;
}
