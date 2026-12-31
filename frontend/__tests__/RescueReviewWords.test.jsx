// MEH-4467: a few words and one photo on the review of a surprise bag. They go
// on the business page, so the form offers them only when the server says this
// rating will (`review_goes_public`), and says where they appear.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

import RescueReview from "@/components/rescue/RescueReview";
import { forgetKeptDrafts } from "@/lib/use-kept-draft";
import he from "../messages/he.json";

vi.mock("next-intl", () => ({
  useTranslations: (/** @type {string} */ ns) => {
    const t = (/** @type {string} */ key) =>
      `${ns}.${key}`.split(".").reduce((o, k) => o?.[k], /** @type {any} */ (he)) ?? `${ns}.${key}`;
    // «before <contact>words</contact> after»
    t.rich = (/** @type {string} */ key, /** @type {any} */ tags) => {
      const [before, words, after] = t(key).split(/<\/?contact>/);
      return [before, <span key="contact">{tags.contact(words)}</span>, after];
    };
    return t;
  },
}));
vi.mock("@/i18n/navigation", async () => ({ Link: (await import("./helpers/plain-link")).PlainLink }));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => ({ user: { id: "u1" } }) }));
const { submitReview, apiPost } = vi.hoisted(() => ({ submitReview: vi.fn(), apiPost: vi.fn() }));
vi.mock("@/lib/rescue", () => ({ submitReview }));
vi.mock("@/lib/api", () => ({ default: { post: apiPost } }));

const PHOTO = "https://res.cloudinary.com/demo/image/upload/v1/mehamakor/u/k/reviews/a.jpg";
const file = () => new File(["x"], "p.jpg", { type: "image/jpeg" });
const send = () => fireEvent.click(screen.getByTestId("rescue-review-submit"));
const words = (/** @type {string} */ value) =>
  fireEvent.change(screen.getByTestId("rescue-review-comment"), { target: { value } });
const pickPhoto = () =>
  fireEvent.change(screen.getByTestId("review-photo-input"), { target: { files: [file()] } });

beforeEach(() => {
  forgetKeptDrafts();
  submitReview.mockReset().mockResolvedValue({ id: "r1" });
  apiPost.mockReset().mockResolvedValue({ data: { url: PHOTO } });
});

describe("something was wrong with the bag (MEH-4467)", () => {
  it("«כתבו לנו» is a link to the contact page", () => {
    render(<RescueReview orderId="o1" goesPublic />);
    const link = screen.getByTestId("rescue-review-contact");
    expect(link).toHaveAttribute("href", "/contact?topic=order");
    expect(link.textContent).toBe("כתבו לנו");
  });
});

describe("a rating that goes on the business page", () => {
  it("sends the words and the photo with the stars", async () => {
    const onDone = vi.fn();
    render(<RescueReview orderId="o1" goesPublic onDone={onDone} />);
    expect(screen.getByTestId("rescue-review-public-note").textContent).toBe(he.rescue.review.public_note);
    expect(screen.getByTestId("rescue-review-contents-note").textContent).toBe(he.rescue.review.contents_note);
    fireEvent.click(screen.getByTestId("rescue-review-star-5"));
    words("  לחם טרי ועוגיות מעולות ");
    pickPhoto();
    await screen.findByTestId("review-photo-remove");
    // One photo: the «+» tile is gone.
    expect(screen.queryByTestId("review-photo-add")).toBeNull();
    send();
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(submitReview).toHaveBeenCalledWith("o1", {
      rating: 5,
      contents_tags: [],
      public: true,
      owner_sees: true,
      comment: "לחם טרי ועוגיות מעולות",
      photo_url: PHOTO,
    });
  });

  it("the stars alone are enough: no empty text or photo is sent", async () => {
    render(<RescueReview orderId="o1" goesPublic />);
    fireEvent.click(screen.getByTestId("rescue-review-star-3"));
    words("   ");
    send();
    await waitFor(() => expect(submitReview).toHaveBeenCalledWith("o1", { rating: 3, contents_tags: [], public: true, owner_sees: true }));
  });

  it("a text under 10 characters is not sent, and stays in the field", () => {
    render(<RescueReview orderId="o1" goesPublic />);
    fireEvent.click(screen.getByTestId("rescue-review-star-3"));
    words("טעים");
    send();
    expect(screen.getByTestId("rescue-review-error").textContent).toBe(he.reviews.error_body_too_short);
    expect(submitReview).not.toHaveBeenCalled();
    expect(screen.getByTestId("rescue-review-comment")).toHaveValue("טעים");
  });

  it("waits for a photo that is still uploading", async () => {
    let finish = (/** @type {any} */ _v) => {};
    apiPost.mockReturnValue(new Promise((res) => { finish = res; }));
    render(<RescueReview orderId="o1" goesPublic />);
    fireEvent.click(screen.getByTestId("rescue-review-star-3"));
    pickPhoto();
    await waitFor(() => expect(screen.getByTestId("rescue-review-submit")).toBeDisabled());
    finish({ data: { url: PHOTO } });
    await waitFor(() => expect(screen.getByTestId("rescue-review-submit")).toBeEnabled());
  });

  it("says why the server refused, and leaving the page keeps what she wrote", async () => {
    const why = "הטקסט לא עבר את הבדיקה";
    submitReview.mockRejectedValue({ response: { status: 422, data: { detail: why } } });
    const { unmount } = render(<RescueReview orderId="o1" goesPublic />);
    fireEvent.click(screen.getByTestId("rescue-review-star-2"));
    words("טקסט שהשרת לא מקבל");
    send();
    expect((await screen.findByTestId("rescue-review-error")).textContent).toBe(why);
    unmount();
    render(<RescueReview orderId="o1" goesPublic />);
    expect(screen.getByTestId("rescue-review-comment")).toHaveValue("טקסט שהשרת לא מקבל");
    expect(screen.getByTestId("rescue-review-star-2")).toHaveAttribute("aria-checked", "true");
  });
});

it("a rating that stays with the bag asks for no text or photo, and says so", async () => {
  render(<RescueReview orderId="o1" goesPublic={false} />);
  expect(screen.getByTestId("rescue-review-public-note").textContent).toBe(he.rescue.review.private_note);
  expect(screen.getByTestId("rescue-review-contents-note").textContent).toBe(he.rescue.review.contents_note);
  expect(screen.queryByTestId("rescue-review-comment")).toBeNull();
  expect(screen.queryByTestId("review-photo-picker")).toBeNull();
  fireEvent.click(screen.getByTestId("rescue-review-star-4"));
  send();
  await waitFor(() => expect(submitReview).toHaveBeenCalledWith("o1", { rating: 4, contents_tags: [], public: false, owner_sees: true }));
});

it.each([true, false])("what was in the bag in her own words is sent for the business (public: %s)", async (goesPublic) => {
  render(<RescueReview orderId="o1" goesPublic={goesPublic} />);
  fireEvent.click(screen.getByTestId("rescue-review-star-4"));
  fireEvent.change(screen.getByLabelText(he.rescue.review.contents_text), { target: { value: " לחם שאור " } });
  send();
  await waitFor(() => expect(submitReview).toHaveBeenCalledWith("o1", { rating: 4, contents_tags: [], contents_text: "לחם שאור", public: goesPublic, owner_sees: true }));
});
