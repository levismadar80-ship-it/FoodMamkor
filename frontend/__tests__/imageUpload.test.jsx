// The one way the site uploads a photo (lib/image-upload.js): the URL reaches
// the form, a failure says one clear line, and the same photo can be tried again.
import { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_UPLOAD_BYTES } from "@/lib/upload-limits";

const post = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ default: { post } }));

import useImageUpload, { sendImage } from "@/lib/image-upload";

const WORDS = { failed: "failed", type: "type", size: "size" };
const photo = (type = "image/jpeg", size = 3) => {
  const file = new File(["abc"], "a.jpg", { type });
  Object.defineProperty(file, "size", { value: size });
  return file;
};
const refused = (detail) => Object.assign(new Error("x"), { response: { data: { detail } } });

function Field({ words = WORDS, save, ...rest }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const { uploading, pick } = useImageUpload({ words, onError: (m) => setError(m ?? ""), ...rest });
  return (
    <>
      <input type="file" aria-label="photo" disabled={uploading} onChange={(e) => pick(e, save ?? setUrl)} />
      <p data-testid="url">{url}</p>
      <p data-testid="error">{error}</p>
    </>
  );
}

const input = () => screen.getByLabelText("photo");
const pick = (file) => act(async () => void fireEvent.change(input(), { target: { files: [file] } }));
const said = (id) => screen.getByTestId(id).textContent;

beforeEach(() => post.mockReset());

describe("useImageUpload", () => {
  it("sends the file and hands back its URL", async () => {
    post.mockResolvedValue({ data: { url: "https://x/1.jpg" } });
    render(<Field />);
    const file = photo();
    await pick(file);
    expect(post.mock.calls[0][0]).toBe("/upload/image");
    expect(post.mock.calls[0][1].get("file")).toBeInstanceOf(File);
    expect(said("url")).toBe("https://x/1.jpg");
    expect(input()).not.toBeDisabled();
  });

  it("is busy until the save that follows the upload ends", async () => {
    post.mockResolvedValue({ data: { url: "u" } });
    let saved;
    render(<Field save={() => new Promise((resolve) => { saved = resolve; })} />);
    await pick(photo());
    expect(input()).toBeDisabled();
    await act(async () => saved());
    expect(input()).not.toBeDisabled();
  });

  it.each([
    ["the server's own line", refused("גדול מדי"), "גדול מדי"],
    ["the general line when the server says nothing", new Error("network"), "failed"],
  ])("a failure shows %s, and the next photo clears it", async (_, err, line) => {
    post.mockRejectedValueOnce(err).mockResolvedValueOnce({ data: { url: "u2" } });
    render(<Field />);
    await pick(photo());
    expect(said("error")).toBe(line);
    expect(said("url")).toBe("");
    await pick(photo());
    expect(said("error")).toBe("");
    expect(said("url")).toBe("u2");
  });

  it("an answer without a URL is a failure, not an empty photo", async () => {
    post.mockResolvedValue({ data: {} });
    render(<Field />);
    await pick(photo());
    expect(said("error")).toBe("failed");
  });

  it.each([
    ["type", photo("application/pdf")],
    ["size", photo("image/gif", MAX_UPLOAD_BYTES + 1)],
  ])("a form with its own words refuses a wrong %s before sending", async (line, file) => {
    render(<Field />);
    await pick(file);
    expect(said("error")).toBe(line);
    expect(post).not.toHaveBeenCalled();
  });

  it("a form without them leaves the decision to the server", async () => {
    post.mockResolvedValue({ data: { url: "u" } });
    render(<Field words={{ failed: "failed" }} />);
    await pick(photo("image/heic"));
    expect(said("url")).toBe("u");
  });

  it("closing the file window without a photo does nothing", async () => {
    render(<Field />);
    await act(async () => void fireEvent.change(input(), { target: { files: [] } }));
    expect(post).not.toHaveBeenCalled();
    expect(input()).not.toBeDisabled();
  });
});

it.each([
  ["avatar", undefined, "/upload/avatar"],
  ["kashrutCert", undefined, "/upload/kashrut-cert"],
  ["ownerPhoto", undefined, "/upload/owner-photo"],
  ["ownerPhotoOf", "p1", "/upload/owner-photo/p1"],
  ["productImage", "i1", "/upload/product-image/i1"],
  ["reviewPhoto", undefined, "/upload/review-photo"],
  ["requestPhoto", { headers: {} }, "/upload/request-photo"],
])("sendImage to %s posts to its own route", async (to, arg, path) => {
  post.mockResolvedValue({ data: { url: "u" } });
  await expect(sendImage(photo(), to, arg)).resolves.toBe("u");
  expect(post.mock.calls[0][0]).toBe(path);
});
