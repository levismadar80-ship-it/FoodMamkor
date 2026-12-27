// MEH-4856: DELETE /admin/producers/{id}/video had no screen.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import AdminVideoRemove from "@/components/admin/AdminVideoRemove";

vi.mock("@/lib/api", () => ({ default: { delete: vi.fn() } }));

const copy = he.admin.producers.video;
const VIDEO = { provider: "youtube", id: "abc", url: "https://www.youtube.com/watch?v=abc", plays_in_page: true };
const mount = (props) =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <AdminVideoRemove producerId="p-9" video={VIDEO} {...props} />
    </NextIntlClientProvider>,
  );

describe("AdminVideoRemove", () => {
  beforeEach(() => api.delete.mockReset());

  it.each([
    ["no video on the page", { video: null }],
    ["a business not created yet", { producerId: null }],
  ])("renders nothing for %s", (_name, props) => {
    mount(props);
    expect(screen.queryByTestId("admin-video-remove")).toBeNull();
  });

  it("removes only after the confirm step, then says so", async () => {
    api.delete.mockResolvedValue({ data: {} });
    mount();
    expect(screen.getByRole("link")).toHaveAttribute("href", VIDEO.url);
    fireEvent.click(screen.getByTestId("admin-video-remove-open"));
    expect(screen.getByText(copy.confirm)).toBeInTheDocument();
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("admin-video-remove-yes"));
    expect(await screen.findByTestId("admin-video-removed")).toHaveTextContent(copy.removed);
    expect(api.delete).toHaveBeenCalledExactlyOnceWith("/admin/producers/p-9/video");
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByTestId("admin-video-remove-open")).toBeNull();
  });

  it("cancel closes the question and sends nothing, and the focus follows", () => {
    mount();
    const press = (button) => { button.focus(); fireEvent.click(button); };
    press(screen.getByTestId("admin-video-remove-open"));
    const cancel = screen.getByRole("button", { name: he.dashboard.producer.video.remove_cancel });
    expect(cancel).toHaveFocus();
    press(cancel);
    expect(screen.getByTestId("admin-video-remove-open")).toHaveFocus();
    expect(screen.queryByText(copy.confirm)).toBeNull();
    expect(screen.getByTestId("admin-video-remove-open")).toBeInTheDocument();
    expect(api.delete).not.toHaveBeenCalled();
  });

  it("a failed removal keeps the video, says why and can be tried again", async () => {
    api.delete.mockRejectedValueOnce(new Error("network"));
    mount();
    fireEvent.click(screen.getByTestId("admin-video-remove-open"));
    fireEvent.click(screen.getByTestId("admin-video-remove-yes"));
    expect(await screen.findByTestId("admin-video-remove-error")).toHaveTextContent(copy.error);
    expect(screen.getByRole("link")).toHaveAttribute("href", VIDEO.url);
    fireEvent.click(screen.getByTestId("admin-video-remove-open"));
    expect(screen.queryByTestId("admin-video-remove-error")).toBeNull();
  });
});
