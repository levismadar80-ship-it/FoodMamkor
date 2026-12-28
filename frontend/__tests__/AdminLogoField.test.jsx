/**
 * MEH-3611 (admin half) — the logo on the admin producer form.
 * States: no logo / a logo (shown, replace, remove); the extension's
 * candidate is uploaded once when there is no logo, and never over one.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const post = vi.fn();
vi.mock("@/lib/api", () => ({ default: { post: (...a) => post(...a) } }));

import AdminLogoField from "@/components/admin/AdminLogoField";
import { optimizeCloudinary } from "@/lib/cloudinary"; // MEH-4190: previews ask for the stored copy

const L = he.dashboard.producer.logo;
const JPEG = "data:image/jpeg;base64,/9j/4AAQ";
const URL1 = "https://res.cloudinary.com/x/image/upload/v1/mehamakor/u/a/logo.jpg";

const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  post.mockReset();
  post.mockResolvedValue({ data: { url: URL1 } });
});

describe("AdminLogoField", () => {
  it("no logo: upload button, no preview, no remove", () => {
    wrap(<AdminLogoField url={null} onChange={() => {}} />);
    expect(screen.getByText(L.cta)).toBeTruthy();
    expect(screen.queryByTestId("admin-logo-preview")).toBeNull();
    expect(screen.queryByTestId("admin-logo-remove")).toBeNull();
  });

  it("a logo: preview, replace, and remove clears it", () => {
    const onChange = vi.fn();
    wrap(<AdminLogoField url={URL1} onChange={onChange} />);
    expect(screen.getByTestId("admin-logo-preview").getAttribute("src")).toBe(optimizeCloudinary(URL1, { width: 320 }));
    expect(screen.getByText(L.replace_cta)).toBeTruthy();
    fireEvent.click(screen.getByTestId("admin-logo-remove"));
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it("a picked file is uploaded and its URL handed to the form", async () => {
    const onChange = vi.fn();
    wrap(<AdminLogoField url={null} onChange={onChange} />);
    const file = new File(["x"], "logo.png", { type: "image/png" });
    fireEvent.change(screen.getByTestId("admin-logo-input"), { target: { files: [file] } });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(URL1));
    expect(post.mock.calls[0][0]).toBe("/upload/image");
  });

  it("the extension's profile picture becomes the logo, once", async () => {
    const onChange = vi.fn();
    const { rerender } = wrap(<AdminLogoField url={null} onChange={onChange} candidate={JPEG} />);
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(URL1));
    rerender(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <AdminLogoField url={null} onChange={onChange} candidate={JPEG} />
      </NextIntlClientProvider>,
    );
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("a candidate never replaces a logo already there", () => {
    wrap(<AdminLogoField url={URL1} onChange={() => {}} candidate={JPEG} />);
    expect(post).not.toHaveBeenCalled();
  });

  it("a failed upload says so", async () => {
    post.mockRejectedValueOnce(new Error("boom"));
    wrap(<AdminLogoField url={null} onChange={() => {}} candidate={JPEG} />);
    expect(await screen.findByText(L.upload_error)).toBeTruthy();
  });
});
