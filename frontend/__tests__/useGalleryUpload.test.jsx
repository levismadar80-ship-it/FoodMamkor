import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import useGalleryUpload from "@/components/admin/useGalleryUpload";

vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));

const photo = (name) => new File(["x"], name, { type: "image/jpeg" });
const wrapper = ({ children }) => <NextIntlClientProvider locale="he" messages={he}>{children}</NextIntlClientProvider>;

async function upload(answers) {
  for (const answer of answers) {
    if (answer instanceof Error) api.post.mockRejectedValueOnce(answer);
    else api.post.mockResolvedValueOnce({ data: answer });
  }
  const added = [];
  const { result } = renderHook(() => useGalleryUpload((url) => added.push(url)), { wrapper });
  await act(() => result.current.upload(answers.map((_, i) => photo(`${i}.jpg`))));
  return { added, failure: result.current.failure };
}

describe("useGalleryUpload", () => {
  beforeEach(() => vi.clearAllMocks());

  it("keeps the photos that went up when one in the middle fails", async () => {
    const { added, failure } = await upload([{ url: "a" }, Object.assign(new Error("x"), { response: { status: 500 } }), { url: "c" }]);
    expect(added).toEqual(["a", "c"]);
    expect(failure).toContain("תמונה אחת מתוך 3");
  });

  it("an answer without a photo is not told as a network problem", async () => {
    const { added, failure } = await upload([{}]);
    expect(added).toEqual([]);
    expect(failure).toContain(he.admin.producers.form.errors.image_upload);
  });

  it("stops at the upload limit and counts the rest as failed", async () => {
    const { failure } = await upload([Object.assign(new Error("x"), { response: { status: 429 } }), { url: "b" }, { url: "c" }]);
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(failure).toContain("3");
  });
});
