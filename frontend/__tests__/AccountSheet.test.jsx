import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, queryAllByAttribute } from "@testing-library/react";
import AccountSheet from "@/components/AccountSheet";

// MEH-878: AccountSheet reads useTranslations() at the root (no namespace) —
// the mock echoes the key so assertions can target stable strings.
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key) => (ns ? `${ns}.${key}` : key),
}));

// MEH-2578: the sheet takes Link from @/i18n/navigation (locale-aware).
const pathRef = vi.hoisted(() => ({ current: "/" }));
vi.mock("@/components/WaitingOrdersCount", () => ({ default: () => null }));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => pathRef.current,
  Link: ({ children, href, ...props }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

// LanguageToggle pulls its own next-intl/navigation deps — stub it; the sheet
// only embeds it, it isn't part of this surface's behavior.
vi.mock("@/components/LanguageToggle", () => ({ LanguageNames: () => null,
  default: () => <button type="button">lang-toggle</button>,
}));

const gate = vi.hoisted(() => ({ ordersOn: false }));
vi.mock("@/lib/use-my-orders-nav-gate", () => ({
  useMyOrdersNavGate: () => gate.ordersOn,
}));
beforeEach(() => { gate.ordersOn = false; });

const baseProps = () => ({
  open: true,
  onClose: vi.fn(),
  user: null,
  logout: vi.fn(),
});

describe("AccountSheet on the two sides (Sapir 02/01/2027)", () => {
  const owner = { name: "דנה", role: "producer", producer_id: "p-1", producer_status: "approved" };
  it("inside the dashboard the way out replaces the dashboard row, for an owner and for order staff", () => {
    pathRef.current = "/producer/dashboard/orders";
    for (const user of [owner, { name: "נועה", role: "user", staff_of: { id: "p-1" } }]) {
      const view = render(<AccountSheet {...baseProps()} user={user} />);
      expect(screen.getByTestId("account-sheet-switch")).toHaveAttribute("href", "/");
      const hrefs = screen.getAllByRole("link", { hidden: true }).map((link) => link.getAttribute("href"));
      expect(hrefs.filter((href) => href.startsWith("/producer/dashboard"))).toEqual([]);
      view.unmount();
    }
    pathRef.current = "/";
  });
  it("on the site there is the dashboard row and no way out", () => {
    render(<AccountSheet {...baseProps()} user={owner} />);
    expect(screen.getByTestId("account-sheet-switch")).toHaveAttribute("href", "/producer/dashboard");
  });
});

describe("AccountSheet", () => {
  // The X stands on the line of the title; with the state inside it, the title was two lines.
  it("the title is the name alone, and the state is the line under it", () => {
    render(<AccountSheet {...baseProps()} user={{ name: "Dana" }} />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(/^Dana$/);
  });

  it("renders nothing when closed", () => {
    const { container } = render(<AccountSheet {...baseProps()} open={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("the page behind does not scroll while the sheet is open (MEH-4821)", () => {
    const { rerender, unmount } = render(<AccountSheet {...baseProps()} />);
    expect(document.body.style.overflow).toBe("hidden");
    rerender(<AccountSheet {...baseProps()} open={false} />);
    expect(document.body.style.overflow).toBe("");
    rerender(<AccountSheet {...baseProps()} />);
    unmount();
    expect(document.body.style.overflow).toBe("");
  });

  it("on an iPhone tab, the add-to-home-screen row sits in the menu (Sapir 23/12)", () => {
    Object.defineProperty(navigator, "userAgent", { configurable: true, value: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" });
    try {
      render(<AccountSheet {...baseProps()} />);
      expect(screen.getByRole("button", { name: "modals.install_prompt.title" })).toBeInTheDocument();
    } finally {
      delete navigator.userAgent;
    }
  });

  // MEH-4821: a dir="rtl" of its own mirrored the whole sheet on /en.
  it("takes its direction from the page, and its arrows point onward there", () => {
    render(<div dir="ltr" data-testid="page"><AccountSheet {...baseProps()} /></div>);
    const sheet = screen.getByRole("dialog");
    const nearestDir = queryAllByAttribute("dir", document.body, /^/).filter((el) => el.contains(sheet)).at(-1);
    expect(nearestDir).toBe(screen.getByTestId("page"));
    const business = screen.getByRole("link", { name: "account.sheet.biz_cta" });
    expect(queryAllByAttribute("class", business, /(^| )ltr:rotate-180( |$)/)).toHaveLength(1);
  });

  it("guest state: shows the login row and hides logout", () => {
    render(<AccountSheet {...baseProps()} user={null} />);
    expect(
      screen.getByRole("link", { name: /nav\.login/ }),
    ).toHaveAttribute("href", "/login");
    expect(
      screen.queryByText("account.menu.logout"),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveAttribute(
      "aria-label",
      "nav.account",
    );
  });

  it("MEH-3026: on a business page the login row returns the guest to that page", async () => {
    window.history.pushState({}, "", "/en/ruach-hasadeh");
    render(<AccountSheet {...baseProps()} user={null} />);
    // The link path has no locale (the sheet's Link adds it); the redirect
    // value keeps /en, because the login page pushes it as-is.
    expect(await screen.findByRole("link", { name: /nav\.login/ })).toHaveAttribute(
      "href",
      "/login?redirect=%2Fen%2Fruach-hasadeh",
    );
    window.history.pushState({}, "", "/");
  });

  it("logged-in state: logout button dispatches logout() then onClose()", () => {
    const logout = vi.fn();
    const onClose = vi.fn();
    render(
      <AccountSheet
        {...baseProps()}
        user={{ name: "דנה" }}
        logout={logout}
        onClose={onClose}
      />,
    );
    expect(screen.getByText("דנה")).toBeInTheDocument();
    // login row is gone once authenticated
    expect(screen.queryByText("nav.login")).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /account\.menu\.logout/ }),
    );
    expect(logout).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    // order is contractual: logout() must fire before the sheet closes
    expect(logout.mock.invocationCallOrder[0]).toBeLessThan(
      onClose.mock.invocationCallOrder[0],
    );
  });

  it("renders favorites + settings nav links with correct hrefs", () => {
    render(<AccountSheet {...baseProps()} user={{ name: "X" }} />);
    expect(
      screen.getByRole("link", { name: /nav\.favorites/ }),
    ).toHaveAttribute("href", "/favorites");
    expect(
      screen.getByRole("link", { name: /account\.menu\.settings/ }),
    ).toHaveAttribute("href", "/settings");
  });

  it("MEH-4785: a guest sees login, favorites, the business CTA and language — no settings", () => {
    render(<AccountSheet {...baseProps()} user={null} />);
    const hrefs = screen
      .getAllByRole("link")
      .map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/login", "/favorites", "/register/producer"]);
    expect(screen.queryByText("account.menu.settings")).not.toBeInTheDocument();
  });

  it("MEH-1228: producer sees the dashboard row first (→ /producer/dashboard)", () => {
    render(
      <AccountSheet {...baseProps()} user={{ name: "מיה", role: "producer" }} />,
    );
    expect(
      screen.getByRole("link", { name: /account\.menu\.dashboard/ }),
    ).toHaveAttribute("href", "/producer/dashboard");
    // first row: precedes favorites in DOM order
    const hrefs = screen
      .getAllByRole("link")
      .map((a) => a.getAttribute("href"));
    expect(hrefs.indexOf("/producer/dashboard")).toBeLessThan(
      hrefs.indexOf("/favorites"),
    );
  });

  it("MEH-1228: consumer does not see the dashboard row", () => {
    render(
      <AccountSheet {...baseProps()} user={{ name: "דנה", role: "consumer" }} />,
    );
    expect(
      screen.queryByText("account.menu.dashboard"),
    ).not.toBeInTheDocument();
  });

  // MEH-669 gate, MEH-1703 chunk 3: this used to drive the `showBiz` prop
  // directly. The prop is gone — the sheet reads audience "consumer" off the
  // registry — so the test now drives the gate's REAL input, the user's role.
  //
  // That is strictly stronger than what it replaced: the prop-based version
  // passed even if the caller computed the predicate wrongly, because it set
  // the answer by hand. This version cannot.
  it("the MEH-669 gate hides the business CTA from producers and admins", () => {
    for (const role of ["producer", "admin"]) {
      const { unmount } = render(
        <AccountSheet {...baseProps()} user={{ name: "X", role }} />,
      );
      expect(
        screen.queryByText("account.sheet.add_business"),
      ).not.toBeInTheDocument();
      unmount();
    }
  });

  it("preserves the guest CTA, and names the signed-in action distinctly", () => {
    const { rerender } = render(<AccountSheet {...baseProps()} />);
    const guest = screen.getByRole("link", { name: "account.sheet.biz_cta" });
    expect(guest).toHaveAttribute("href", "/register/producer");
    expect(guest.querySelectorAll("svg")).toHaveLength(2);
    rerender(<AccountSheet {...baseProps()} user={{ name: "דנה", role: "consumer" }} />);
    const consumer = screen.getByRole("link", { name: "account.sheet.add_business" });
    expect(consumer).toHaveAttribute("href", "/register/producer");
    expect(consumer.querySelectorAll("svg")).toHaveLength(2);
  });

  const linkPaths = () => screen.getAllByRole("link").map((el) => el.getAttribute("href"));

  it.each([true, false])("places customer orders first only with history (%s)", (history) => {
    gate.ordersOn = history;
    render(<AccountSheet {...baseProps()} user={{ name: "דנה", role: "consumer" }} />);
    expect(linkPaths()).toEqual([
      ...(history ? ["/my-orders"] : []), "/favorites", "/settings", "/register/producer",
    ]);
  });

  it("a pending producer opens the existing status dashboard as a secondary action", () => {
    gate.ordersOn = true;
    render(<AccountSheet {...baseProps()} user={{ name: "דנה", role: "producer", producer_id: "p1", producer_status: "pending", producer_kind: "producer" }} />);
    expect(linkPaths()).toEqual(["/my-orders", "/favorites", "/settings", "/producer/dashboard"]);
    expect(screen.getByRole("link", { name: "account.sheet.join_status" })).toHaveAttribute("href", "/producer/dashboard");
    expect(screen.queryByText("sweep_tail.event_new.crumb_dashboard")).not.toBeInTheDocument();
    expect(screen.queryByText("account.sheet.add_business")).not.toBeInTheDocument();
  });

  it("an approved business sees management first, then its owner's own purchases", () => {
    gate.ordersOn = true;
    render(<AccountSheet {...baseProps()} user={{ name: "דנה", role: "producer", producer_id: "p1", producer_status: "approved", producer_kind: "producer" }} />);
    expect(linkPaths()).toEqual(["/producer/dashboard", "/my-orders", "/favorites", "/settings"]);
    expect(screen.getByRole("link", { name: "account.menu.dashboard" })).toHaveAttribute("href", "/producer/dashboard");
    expect(screen.getByRole("link", { name: "my_orders.title_business" })).toBeInTheDocument();
  });

  it.each([["draft", "producer"], ["rejected", "producer"], ["inactive", "producer"], ["approved", "organizer"]])(
    "keeps the safe existing dashboard label for %s/%s", (producer_status, producer_kind) => {
      render(<AccountSheet {...baseProps()} user={{ name: "דנה", role: "producer", producer_id: "p1", producer_status, producer_kind }} />);
      expect(screen.getByRole("link", { name: "account.menu.dashboard" })).toBeInTheDocument();
      expect(screen.queryByText("sweep_tail.event_new.crumb_dashboard")).not.toBeInTheDocument();
      expect(screen.queryByText("account.sheet.join_status")).not.toBeInTheDocument();
    },
  );

  it.each([["admin", "/admin"], ["consumer", "/producer/dashboard/orders"]])(
    "keeps privileged work ahead of shopping (%s)", (role, workPath) => {
      gate.ordersOn = true;
      render(<AccountSheet {...baseProps()} user={{ name: "דנה", role, staff_of: role === "consumer" ? { id: "p1" } : null }} />);
      expect(linkPaths().slice(0, 3)).toEqual([workPath, "/my-orders", "/favorites"]);
    },
  );

  it("scrim click closes the sheet", () => {
    const onClose = vi.fn();
    render(<AccountSheet {...baseProps()} onClose={onClose} />);
    fireEvent.click(screen.getByRole("presentation"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

// Sapir 2/1/2027: a framed button among plain lines looked like a fault.
describe("AccountSheet is one window and one kind of row (MEH-4821)", () => {
  const looksOf = (user) => {
    const view = render(<AccountSheet {...baseProps()} user={user} />);
    const looks = screen.getAllByRole("link").map((el) => el.className);
    view.unmount();
    return looks;
  };
  it.each([
    ["a guest", null],
    ["a customer", { name: "דנה", role: "consumer" }],
    ["an owner", { name: "דנה", role: "producer", producer_id: "p1", producer_status: "approved" }],
  ])("%s: every link is drawn the same", (_, user) => {
    const looks = looksOf(user);
    expect(looks.length).toBeGreaterThan(1);
    expect(new Set(looks).size).toBe(1);
  });
  it("opens from the bottom edge, with the handle every phone sheet has", () => {
    render(<AccountSheet {...baseProps()} />);
    expect(screen.getByTestId("dialog-sheet-handle")).toBeInTheDocument();
  });
});

// MEH-3271 (Sapir 18/11): a visible ✕ — the scrim alone is not discoverable.
describe("AccountSheet visible close (MEH-3271)", () => {
  it("a labelled ✕ at the reading end closes the sheet", () => {
    const props = baseProps();
    render(<AccountSheet {...props} />);
    const close = screen.getByTestId("account-sheet-close");
    expect(close).toHaveAttribute("aria-label", "nav.menu_close");
    expect(screen.getByText((_, el) => "windowHead" in el.dataset)).toContainElement(close); // the site's one window top
    fireEvent.click(close);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});
