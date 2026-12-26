/**
 * MEH-3751 follow-up (04/12) — «או העלו צילום של המודעה» in FormFillBox.
 * A photo of the post comes back as its text; the text is put in the box and
 * read into a draft through the text route. Cases: no `photo` prop (no
 * button) · text found (box filled, draft read) · no text / a failed read /
 * too little text (the photo line, nothing read) · the admin's route.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import FormFillBox from "@/components/FormFillBox";

const PF = he.page_fill;
const POST_TEXT = "סדנת לחם מחמצת ביום שישי 11.12 בשעה 9:00, 180 ש״ח, עד 8 משתתפים.";
const DRAFT = { title: "סדנת לחם מחמצת", city: null };

const apiMock = vi.hoisted(() => {
  const state = { photo: null, photoError: null };
  return {
    state,
    post: vi.fn((url) => {
      if (url.endsWith("/ai-fill-image")) {
        return state.photoError ? Promise.reject(state.photoError) : Promise.resolve({ data: state.photo });
      }
      return Promise.resolve({ data: { form: "experience", draft: DRAFT } });
    }),
  };
});
vi.mock("@/lib/api", () => ({ default: apiMock }));

function renderBox(props = {}) {
  const onDraft = vi.fn();
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <FormFillBox form="experience" title="יש לכם מודעה?" intro="intro" onDraft={onDraft} photo {...props} />
    </NextIntlClientProvider>,
  );
  fireEvent.click(screen.getByTestId("form-fill-experience-toggle"));
  return onDraft;
}

function upload() {
  const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "post.png", { type: "image/png" });
  fireEvent.change(screen.getByTestId("form-fill-experience-photo-input"), { target: { files: [file] } });
}

const textCalls = () => apiMock.post.mock.calls.filter(([url]) => url.includes("/ai-fill/"));

describe("FormFillBox photo", () => {
  beforeEach(() => {
    apiMock.post.mockClear();
    apiMock.state.photo = { text: POST_TEXT };
    apiMock.state.photoError = null;
  });

  it("says where a photo is sent above the button, since a picked photo is sent at once", () => {
    renderBox();
    const notice = screen.getByTestId("form-fill-experience-notice");
    expect(notice).toBeVisible();
    expect(notice.compareDocumentPosition(screen.getByTestId("form-fill-experience-photo")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("offers no photo button without the photo prop", () => {
    renderBox({ photo: false });
    expect(screen.queryByTestId("form-fill-experience-photo")).toBeNull();
    expect(screen.queryByText(PF.photo)).toBeNull();
  });

  it("puts the photo's text in the box and reads the draft from it", async () => {
    const onDraft = renderBox();
    expect(screen.getByTestId("form-fill-experience-photo")).toHaveTextContent(PF.photo);
    upload();
    await waitFor(() => expect(onDraft).toHaveBeenCalledWith(DRAFT));
    const [url, body] = apiMock.post.mock.calls[0];
    expect(url).toBe("/producers/me/ai-fill-image");
    expect(body).toBeInstanceOf(FormData);
    expect(body.get("file")).toBeTruthy();
    expect(textCalls()).toEqual([["/producers/me/ai-fill/experience", { text: POST_TEXT }]]);
  });

  it.each([
    ["no text on the photo", () => { apiMock.state.photo = { text: "" }; }, ""],
    ["a failed read", () => { apiMock.state.photoError = { response: { status: 503 } }; }, ""],
    ["too little text", () => { apiMock.state.photo = { text: "סדנה" }; }, "סדנה"],
  ])("%s: says so, keeps what was found, reads nothing", async (_name, arrange, kept) => {
    arrange();
    const onDraft = renderBox();
    upload();
    expect(await screen.findByText(PF.photo_failed)).toBeInTheDocument();
    expect(screen.getByTestId("form-fill-experience-text")).toHaveValue(kept);
    expect(textCalls()).toHaveLength(0);
    expect(onDraft).not.toHaveBeenCalled();
  });

  it("a file the server refuses shows the server's reason, not «could not read»", async () => {
    const reason = "אפשר להעלות תמונות JPG/PNG/WebP או קובץ PDF";
    apiMock.state.photoError = { response: { status: 415, data: { detail: reason } } };
    renderBox();
    upload();
    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(screen.queryByText(PF.photo_failed)).toBeNull();
    expect(textCalls()).toHaveLength(0);
  });

  it("reads through the admin's routes for an admin", async () => {
    const onDraft = renderBox({ producerId: "p-9" });
    upload();
    await waitFor(() => expect(onDraft).toHaveBeenCalled());
    expect(apiMock.post.mock.calls.map(([url]) => url)).toEqual([
      "/admin/producers/p-9/ai-fill-image",
      "/admin/producers/p-9/ai-fill/experience",
    ]);
  });
});
