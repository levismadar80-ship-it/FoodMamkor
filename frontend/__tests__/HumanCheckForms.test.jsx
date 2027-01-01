/**
 * MEH-4467 — each public form sends the robot check's token with its own
 * request, asks for it under its own name inside itself, and says why when
 * the server refuses.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import api from "@/lib/api";
import ContactClient from "@/app/[locale]/contact/ContactClient";
import OwnBusinessRequestClient from "@/app/[locale]/recommend/OwnBusinessRequestClient";
import RecommendClient from "@/app/[locale]/recommend/RecommendClient";
import Footer from "@/components/Footer";
import OrderSheetPhone from "@/components/public/OrderSheetPhone";

const TOKEN = { headers: { "X-Human-Check": "token-1" } };
const REFUSED = { response: { status: 403, data: { detail: { code: "human_check_failed", message: "refused in words" } } } };
const { humanCheck, site } = vi.hoisted(() => ({ humanCheck: vi.fn(), site: { locale: "he" } }));
vi.mock("@/lib/human-check", async (original) => ({ startHumanCheck: () => {}, ...(await original()), humanCheck }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => new Promise(() => {})), post: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }), useOptionalAuth: () => null }));
vi.mock("next-intl", () => ({
  useTranslations: () => Object.assign((key) => key, { rich: (key) => key, raw: () => [], has: () => false }),
  useLocale: () => site.locale,
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children }) => <span>{children}</span>,
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock("@/components/CitySearch", () => ({
  default: ({ id, value, onChange }) => <input data-testid={id} value={value} onChange={(e) => onChange(e.target.value, { known: true })} />,
}));

const type = (label, value) => fireEvent.change(screen.getByLabelText(label, { exact: false }), { target: { value } });
const press = (name) => fireEvent.click(screen.getByRole("button", { name }));

const FORMS = {
  contact: {
    url: "/contact",
    name: "contact",
    send: () => {
      render(<ContactClient />);
      type("field_name_label", "דנה");
      type("forms.email_label", "dana@example.com");
      type("field_message_label", "שאלה");
      press("submit");
    },
  },
  newsletter: {
    url: "/newsletter",
    name: "newsletter",
    send: () => {
      render(<Footer year={2026} />);
      type("nav.footer.newsletter_label", "dana@example.com");
      press("nav.footer.newsletter_submit");
    },
  },
  "a business someone recommends": {
    url: "/business-suggestions",
    name: "business_suggestion",
    send: () => {
      render(<RecommendClient />);
      type("field_name_label", "מאפיית השדה");
      fireEvent.change(screen.getByTestId("recommend-city"), { target: { value: "חיפה" } });
      type("field_instagram_label", "field");
      fireEvent.submit(screen.getByTestId("recommend-form"));
    },
  },
  "a business asking for its own page": {
    url: "/business-suggestions",
    name: "business_suggestion",
    send: () => {
      render(<OwnBusinessRequestClient />);
      type("field_name_label", "מאפיית השדה");
      fireEvent.submit(screen.getByTestId("own-request-form"));
    },
  },
  "the order's phone code": {
    url: "/product-orders/phone-code",
    name: "order_phone_code",
    send: () => {
      render(<OrderSheetPhone producerId="p-1" phone="0501234567" code="" onChange={vi.fn()} />);
      fireEvent.click(screen.getByTestId("order-sheet-send-code"));
    },
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  site.locale = "he";
  humanCheck.mockResolvedValue([TOKEN]);
  api.post.mockResolvedValue({ data: {} });
});

describe.each(Object.entries(FORMS))("%s", (_, { url, name, send }) => {
  it("sends the token, asked for under its own name", async () => {
    send();
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(url, expect.any(Object), TOKEN));
    expect(humanCheck).toHaveBeenCalledWith(name, expect.any(HTMLElement));
  });

  it("says why it was refused", async () => {
    api.post.mockRejectedValue(REFUSED);
    send();
    expect(await screen.findByText("refused in words")).toBeInTheDocument();
  });
});

it("on the English site the order's phone code is asked for in English, with the token", async () => {
  site.locale = "en";
  FORMS["the order's phone code"].send();
  const sentWith = { ...TOKEN, params: { locale: "en" } };
  await waitFor(() => expect(api.post).toHaveBeenCalledWith("/product-orders/phone-code", expect.any(Object), sentWith));
});

it("the newsletter's tick box opens beside the form, not under its arrow button", async () => {
  FORMS.newsletter.send();
  await waitFor(() => expect(humanCheck).toHaveBeenCalled());
  expect(humanCheck.mock.calls[0][1].id).toBe("newsletter");
});
