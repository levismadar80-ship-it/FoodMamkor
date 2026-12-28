/**
 * MEH-4503: an organizer has no business page at /producer/{id} (the backend
 * answers 404 to everyone but her, and the page's server fetch carries no
 * token), her page is /organizers/{slug} (MEH-2461). Found by the weekly
 * golden sweep on 15/12: the dashboard preview sent an approved organizer to
 * /producer/{id}, and the edit cards' «צפייה בעמוד» links pointed there too.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const replace = vi.fn();
const userRef = { current: null };

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: userRef.current, loading: false }),
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/app/[locale]/producer/[id]/ProducerDetail", () => ({
  default: () => <div data-testid="producer-detail" />,
}));

import PreviewClient from "@/app/[locale]/producer/dashboard/preview/PreviewClient";
import { ViewOnPageLink } from "@/app/[locale]/producer/dashboard/edit/cards/ViewOnPageLink";

function wrap(ui) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("the dashboard preview, once approved", () => {
  it("sends an approved business to its public page", () => {
    userRef.current = { role: "producer", producer_id: "p-1", producer_status: "approved", producer_kind: "producer" };
    wrap(<PreviewClient />);
    expect(replace).toHaveBeenCalledWith("/producer/p-1");
  });

  it("sends an approved organizer to her dashboard, never to /producer/{id}", () => {
    userRef.current = { role: "producer", producer_id: "p-2", producer_status: "approved", producer_kind: "organizer" };
    wrap(<PreviewClient />);
    expect(replace).toHaveBeenCalledWith("/producer/dashboard");
    expect(replace).not.toHaveBeenCalledWith("/producer/p-2");
  });
});

describe("the dashboard preview, before approval", () => {
  it("sends a pending organizer to her dashboard, not a business layout", () => {
    userRef.current = { role: "producer", producer_id: "p-2", producer_status: "pending", producer_kind: "organizer" };
    wrap(<PreviewClient />);
    expect(replace).toHaveBeenCalledWith("/producer/dashboard");
    expect(screen.queryByTestId("producer-detail")).toBeNull();
  });

  it("still shows a pending business its page", () => {
    userRef.current = { role: "producer", producer_id: "p-1", producer_status: "pending", producer_kind: "producer" };
    wrap(<PreviewClient />);
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByTestId("producer-detail")).toBeTruthy();
  });
});

describe("«צפייה בעמוד» in an edit card", () => {
  it("shows nothing for an organizer before approval", () => {
    wrap(<ViewOnPageLink producerId="p-2" status="pending" kind="organizer" slug="s" anchor="section-bio" />);
    expect(screen.queryByTestId("view-on-page-section-bio")).toBeNull();
  });

  it("points an approved organizer at /organizers/{slug}", () => {
    wrap(<ViewOnPageLink producerId="p-2" status="approved" kind="organizer" slug="shuk-ha-ikarim" anchor="section-bio" />);
    expect(screen.getByTestId("view-on-page-section-bio")).toHaveAttribute("href", "/organizers/shuk-ha-ikarim");
  });

  it("shows nothing for an approved organizer with no slug yet", () => {
    wrap(<ViewOnPageLink producerId="p-2" status="approved" kind="organizer" anchor="section-bio" />);
    expect(screen.queryByTestId("view-on-page-section-bio")).toBeNull();
  });

  it("keeps a business on its own section of /producer/{id}", () => {
    wrap(<ViewOnPageLink producerId="p-1" status="approved" kind="producer" slug="x" anchor="section-bio" />);
    expect(screen.getByTestId("view-on-page-section-bio")).toHaveAttribute("href", "/producer/p-1#section-bio");
  });
});
