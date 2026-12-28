// MEH-4467: the /admin/dashboard provider numbers each request during render
// instead of resetting flags inside its effect. These pin the two behaviours
// the old resets carried: a retry starts without the old failure (data kept),
// and turning the provider off drops what an earlier admin session loaded.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const get = vi.fn();
vi.mock("@/lib/api", () => ({ default: { get: (...a) => get(...a) } }));

import { AdminDashboardProvider, useAdminDashboard } from "@/app/[locale]/admin/dashboard-data";

function Probe() {
  const { data, loadError, errorDetail, retry } = useAdminDashboard();
  return (
    <button type="button" data-testid="s" onClick={retry}>
      {`${data?.pending_producers ?? "-"}|${loadError}|${errorDetail ?? "-"}`}
    </button>
  );
}
const shown = () => screen.getByTestId("s").textContent;
const tree = (props) => (
  <AdminDashboardProvider {...props}>
    <Probe />
  </AdminDashboardProvider>
);

describe("admin dashboard provider states", () => {
  beforeEach(() => get.mockReset());
  it("a new request clears the old failure while it is in flight", async () => {
    get.mockRejectedValueOnce({ response: { data: { detail: "boom" } } });
    const view = render(tree({ refreshKey: "/admin" }));
    await waitFor(() => expect(shown()).toBe("-|true|boom"));

    let finish;
    get.mockReturnValueOnce(new Promise((res) => { finish = res; }));
    view.rerender(tree({ refreshKey: "/admin/producers" }));
    expect(shown()).toBe("-|false|-");
    finish({ data: { pending_producers: 4 } });
    await waitFor(() => expect(shown()).toBe("4|false|-"));
  });

  it("retry sends the read again and shows its answer", async () => {
    get.mockRejectedValueOnce({ response: { data: { detail: "boom" } } });
    render(tree({ refreshKey: "/admin" }));
    await waitFor(() => expect(shown()).toBe("-|true|boom"));
    get.mockResolvedValueOnce({ data: { pending_producers: 3 } });
    fireEvent.click(screen.getByTestId("s"));
    await waitFor(() => expect(shown()).toBe("3|false|-"));
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("keeps the last counts while the next navigation's read is in flight", async () => {
    get.mockResolvedValueOnce({ data: { pending_producers: 2 } });
    const view = render(tree({ refreshKey: "/admin" }));
    await waitFor(() => expect(shown()).toBe("2|false|-"));
    get.mockReturnValueOnce(new Promise(() => {}));
    view.rerender(tree({ refreshKey: "/admin/users" }));
    expect(shown()).toBe("2|false|-");
  });

  it("drops loaded counts when the provider is turned off, and keeps them dropped on re-enable until the read answers", async () => {
    get.mockResolvedValueOnce({ data: { pending_producers: 5 } });
    const view = render(tree({ refreshKey: "/admin" }));
    await waitFor(() => expect(shown()).toBe("5|false|-"));
    view.rerender(tree({ refreshKey: "/admin", enabled: false }));
    expect(shown()).toBe("-|false|-");
    get.mockReturnValueOnce(new Promise(() => {}));
    view.rerender(tree({ refreshKey: "/admin" }));
    expect(shown()).toBe("-|false|-");
  });
});
