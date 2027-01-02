import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import VerifyClient from "@/app/[locale]/order-destinations/verify/VerifyClient";

// MEH-4432: the email address a business added confirms it wants the orders.
// Load-bearing: opening the link confirms NOTHING (mail scanners open links),
// only the button click POSTs. States: no token · idle → click → success ·
// 400 → invalid · 503 → retry that re-posts.

const post = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ default: { post: (...a) => post(...a) } }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

const t = he.order_destination_verify;

function renderPage(token) {
  return render(
    <NextIntlClientProvider locale="he" messages={he}>
      <VerifyClient token={token} />
    </NextIntlClientProvider>,
  );
}

describe("order destination verify page (MEH-4432)", () => {
  beforeEach(() => {
    post.mockReset();
    window.history.replaceState(null, "", "/order-destinations/verify?token=abc");
  });

  it("opening the page posts nothing and drops the token from the address", () => {
    renderPage("abc");
    expect(post).not.toHaveBeenCalled();
    expect(screen.getByTestId("order-destination-verify-button").textContent).toBe(t.button);
    expect(window.location.search).toBe("");
  });

  it("says what is kept, with the privacy policy, before the click (MEH-4467)", () => {
    renderPage("abc");
    expect(screen.getByText(/שומרת את הכתובת הזאת/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "מדיניות הפרטיות" }).getAttribute("href")).toBe("/privacy");
  });

  it("a click posts the token once and shows the success state", async () => {
    post.mockResolvedValue({ data: {} });
    renderPage("abc");
    fireEvent.click(screen.getByTestId("order-destination-verify-button"));
    await screen.findByTestId("order-destination-verify-success");
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith("/order-destinations/verify", { token: "abc" });
    expect(screen.getByText(t.success_title)).toBeTruthy();
  });

  it("a refused token (400) lands on the invalid-link state", async () => {
    post.mockRejectedValue({ response: { status: 400 } });
    renderPage("abc");
    fireEvent.click(screen.getByTestId("order-destination-verify-button"));
    expect(await screen.findByTestId("order-destination-verify-invalid")).toBeTruthy();
  });

  it("a 503 offers a retry that posts again", async () => {
    post.mockRejectedValueOnce({ response: { status: 503 } }).mockResolvedValue({ data: {} });
    renderPage("abc");
    fireEvent.click(screen.getByTestId("order-destination-verify-button"));
    fireEvent.click(await screen.findByTestId("order-destination-verify-retry"));
    await screen.findByTestId("order-destination-verify-success");
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
  });

  it("no token goes straight to invalid and posts nothing", () => {
    renderPage("");
    expect(screen.getByTestId("order-destination-verify-invalid")).toBeTruthy();
    // A dead link leaves a way to reach us, not only the way home (MEH-4467).
    expect(screen.getByRole("link", { name: he.nav.footer.contact }).getAttribute("href")).toBe("/contact");
    expect(post).not.toHaveBeenCalled();
  });
});
