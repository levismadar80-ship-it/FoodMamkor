/**
 * /recommend?mine=1 — a business asks for a sample page of its own
 * (app/[locale]/recommend/OwnBusinessRequestClient.jsx), and page.js picks
 * that form from the query on the server.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import OwnBusinessRequestClient from "@/app/[locale]/recommend/OwnBusinessRequestClient";
import RecommendPage from "@/app/[locale]/recommend/page";
import api from "@/lib/api";

const trackEvent = vi.fn();
vi.mock("@/lib/analytics", () => ({ trackEvent: (...a) => trackEvent(...a) }));
vi.mock("@/lib/api", () => ({
  default: { post: vi.fn(() => Promise.resolve({ data: { ok: true } })) },
}));
vi.mock("@/app/[locale]/recommend/RecommendClient", () => ({
  default: () => <div data-testid="community-form" />,
}));
vi.mock("@/components/CitySearch", () => ({
  default: ({ id, label, value, onChange, required }) => (
    <input
      data-testid="own-city-search"
      id={id}
      aria-label={label}
      required={required}
      value={value}
      onChange={(e) => onChange(e.target.value, { known: true })}
    />
  ),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn() }));
vi.mock("next-intl", () => ({
  useTranslations: (scope) => {
    const t = (key) => `${scope}.${key}`;
    t.rich = (key) => `${scope}.${key}`;
    return t;
  },
}));

function fill() {
  fireEvent.change(screen.getByLabelText(/recommend\.field_name_label/), {
    target: { value: "המאפייה של רותי" },
  });
  fireEvent.change(screen.getByTestId("own-city-search"), { target: { value: "חיפה" } });
  fireEvent.change(screen.getByLabelText(/recommend\.own\.field_phone_label/), {
    target: { value: "0521234567" },
  });
}

describe("OwnBusinessRequestClient", () => {
  beforeEach(() => vi.clearAllMocks());

  it("asks for the two required fields first: name, then WhatsApp", () => {
    // Sapir 22/12: the WhatsApp number sat last, under eight optional
    // fields, and was easy to miss. Required fields come first.
    render(<OwnBusinessRequestClient />);
    const ids = [...screen.getByTestId("own-request-form").querySelectorAll("input, textarea")]
      .map((el) => el.id)
      .filter(Boolean);
    expect(ids.slice(0, 2)).toEqual(["own-name", "own-phone"]);
  });

  it("posts own_business with the links and shows the success text", async () => {
    render(<OwnBusinessRequestClient />);
    fill();
    fireEvent.change(screen.getByLabelText(/recommend\.own\.field_more_links_label/), {
      target: { value: "https://facebook.com/ruti\nhttps://wolt.com/ruti" },
    });
    fireEvent.click(screen.getByTestId("own-request-submit"));
    await screen.findByTestId("own-request-success");
    const done = screen.getByTestId("own-request-success");
    expect(done).toHaveTextContent("recommend.own.success_title");
    // The message takes focus in an effect, which can run just after it is found.
    await waitFor(() => expect(done).toHaveFocus());
    expect(api.post).toHaveBeenCalledWith(
      "/business-suggestions",
      expect.objectContaining({
        name: "המאפייה של רותי",
        city: "חיפה",
        phone: "0521234567",
        extra_links: "https://facebook.com/ruti\nhttps://wolt.com/ruti",
        own_business: true,
      }),
    );
    // MEH-4406 item 4: the funnel's sample-page exit, with no form content.
    expect(trackEvent).toHaveBeenCalledWith("own_page_requested");
  });

  it("asks for the dashboard's contact fields, each labelled optional, without their helpers", async () => {
    render(<OwnBusinessRequestClient />);
    // Sapir 22/12: every optional field says «(לא חובה)» — the form's own
    // labels, not the dashboard's.
    const labels = ["field_instagram_label", "field_website_label", "field_email_label", "field_facebook_label"];
    for (const key of labels) {
      expect(screen.getByLabelText(new RegExp(`recommend\\.own\\.${key}`))).not.toBeRequired();
    }
    expect(screen.queryByLabelText(/contact_fields\.field_website/)).toBeNull();
    // The helpers speak to a business that already has a page.
    expect(screen.queryByText("contact_fields.website_helper")).toBeNull();
    fill();
    fireEvent.change(screen.getByLabelText(/recommend\.own\.field_email_label/), {
      target: { value: "ruti@example.co.il" },
    });
    fireEvent.change(screen.getByLabelText(/recommend\.own\.field_facebook_label/), {
      target: { value: "https://facebook.com/ruti" },
    });
    fireEvent.click(screen.getByTestId("own-request-submit"));
    await screen.findByTestId("own-request-success");
    expect(api.post).toHaveBeenCalledWith(
      "/business-suggestions",
      expect.objectContaining({ contact_email: "ruti@example.co.il", facebook: "https://facebook.com/ruti" }),
    );
  });

  it("the WhatsApp number is a required field", () => {
    render(<OwnBusinessRequestClient />);
    expect(screen.getByLabelText(/recommend\.own\.field_phone_label/)).toBeRequired();
  });

  it("the city is optional (Sapir 13/12, MEH-4399)", async () => {
    render(<OwnBusinessRequestClient />);
    const city = screen.getByTestId("own-city-search");
    expect(city).not.toBeRequired();
    expect(city).toHaveAccessibleName("recommend.own.field_city_label");
    fireEvent.change(screen.getByLabelText(/recommend\.field_name_label/), {
      target: { value: "המאפייה של רותי" },
    });
    fireEvent.change(screen.getByLabelText(/recommend\.own\.field_phone_label/), {
      target: { value: "0521234567" },
    });
    fireEvent.click(screen.getByTestId("own-request-submit"));
    await screen.findByTestId("own-request-success");
    expect(api.post).toHaveBeenCalledWith(
      "/business-suggestions",
      expect.objectContaining({ city: "", own_business: true }),
    );
  });

  it("uploads a photo to the request route and sends its URL; waits while it uploads", async () => {
    const url = "https://res.cloudinary.com/demo/image/upload/v1/mehamakor/requests/a.jpg";
    let finish;
    api.post.mockImplementationOnce(
      () => new Promise((resolve) => (finish = () => resolve({ data: { url } }))),
    );
    render(<OwnBusinessRequestClient />);
    fill();
    expect(screen.getByRole("group", { name: "recommend.own.field_photos_label" })).toBeInTheDocument();
    expect(screen.getByText("recommend.own.field_photos_hint")).toBeInTheDocument();
    const file = new File(["x"], "p.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByTestId("review-photo-input"), { target: { files: [file] } });
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/upload/request-photo", expect.any(FormData)));
    expect(screen.getByTestId("own-request-submit")).toBeDisabled();
    finish();
    await waitFor(() => expect(screen.getByTestId("own-request-submit")).toBeEnabled());
    fireEvent.click(screen.getByTestId("own-request-submit"));
    await screen.findByTestId("own-request-success");
    expect(api.post).toHaveBeenLastCalledWith(
      "/business-suggestions",
      expect.objectContaining({ photo_urls: [url], own_business: true }),
    );
  });

  it.each([
    ["he", "כתובת המייל לא תקינה"],
    ["en", "recommend.error_generic"], // the server has this one in Hebrew only
  ])("MEH-4467: a refused field is named, in the page's language only (%s)", async (lang, shown) => {
    document.documentElement.lang = lang;
    try {
      api.post.mockRejectedValueOnce({ response: { status: 422, data: { detail: [{ type: "value_error", loc: ["body", "suggester_email"], msg: "כתובת המייל לא תקינה" }] } } });
      render(<OwnBusinessRequestClient />);
      fill();
      fireEvent.click(screen.getByTestId("own-request-submit"));
      expect(await screen.findByTestId("own-request-error")).toHaveTextContent(shown);
    } finally {
      document.documentElement.removeAttribute("lang");
    }
  });

  it("MEH-4467: a wrong Instagram username is said at its field, which takes the focus", async () => {
    const ctx = { code: "invalid_instagram", params: { example: "your_business" } };
    api.post.mockRejectedValueOnce({ response: { status: 422, data: { detail: [{ type: "invalid_instagram", loc: ["body", "instagram"], msg: "the server's sentence", ctx }] } } });
    render(<OwnBusinessRequestClient />);
    fill();
    fireEvent.click(screen.getByTestId("own-request-submit"));
    expect(await screen.findByText("the server's sentence")).toBeInTheDocument();
    const field = screen.getByRole("textbox", { name: /field_instagram/ });
    expect(field).toBeInvalid();
    expect(field).toHaveFocus();
    expect(screen.queryByTestId("own-request-error")).toBeNull();
  });

  it("a failed post keeps the form and shows the error", async () => {
    api.post.mockRejectedValueOnce({ response: { status: 422 } });
    render(<OwnBusinessRequestClient />);
    fill();
    fireEvent.click(screen.getByTestId("own-request-submit"));
    expect(await screen.findByTestId("own-request-error")).toBeInTheDocument();
    expect(screen.getByTestId("own-request-form")).toBeInTheDocument();
    expect(trackEvent).not.toHaveBeenCalledWith("own_page_requested");
  });
});

describe("RecommendPage picks the form from ?mine", () => {
  it("?mine=1 → the business's own request form", async () => {
    render(await RecommendPage({ searchParams: Promise.resolve({ mine: "1" }) }));
    expect(screen.getByTestId("own-request-form")).toBeInTheDocument();
  });

  it("no query → the community recommendation form", async () => {
    render(await RecommendPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByTestId("community-form")).toBeInTheDocument();
  });
});
