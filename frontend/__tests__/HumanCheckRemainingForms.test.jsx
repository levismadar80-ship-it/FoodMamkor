/**
 * MEH-4467 — the last open forms send the robot check's token, asked for inside
 * the form itself, and a refusal is said in the server's words.
 */
import { useRef } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import api from "@/lib/api";
import { readShot, readSite } from "@/lib/presence-read";
import CategoryRequestModal from "@/components/CategoryRequestModal";
import IdentityCard, { useIdentityMatch } from "@/components/RegisterIdentityCheck";
import ReportInfoModal from "@/components/ReportInfoModal";
import ReviewPhotoPicker from "@/components/ReviewPhotoPicker";
import PricingAiFill from "@/components/pricing/PricingAiFill";

const HEADERS = { "X-Human-Check": "token-1" };
const TOKEN = { headers: HEADERS };
const REFUSED = { response: { status: 403, data: { detail: { code: "human_check_failed", message: "refused in words" } } } };
const { humanCheck, toastError } = vi.hoisted(() => ({ humanCheck: vi.fn(), toastError: vi.fn() }));
vi.mock("@/lib/human-check", async (original) => ({ ...(await original()), humanCheck }));
vi.mock("@/lib/toast", () => ({ showToast: { error: toastError, success: vi.fn() } }));
vi.mock("next-intl", () => ({
  useTranslations: () => Object.assign((key) => key, { rich: (key) => key }),
  useLocale: () => "he",
}));
vi.mock("@/i18n/navigation", () => ({ Link: ({ children }) => <span>{children}</span> }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }), useOptionalAuth: () => null }));
vi.mock("@/lib/menu-image", () => ({ shrinkMenuImage: async (file) => file }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));

// As the details step does it: one lookup and one box, handed to the card.
function RegisterIdentityCheck({ phone, requester }) {
  const hostRef = useRef(null);
  return <IdentityCard hostRef={hostRef} match={useIdentityMatch(phone, false, hostRef)} phone={phone} requester={requester} />;
}

const photo = () => new File(["x"], "a.png", { type: "image/png" });

beforeEach(() => {
  vi.clearAllMocks();
  humanCheck.mockResolvedValue([TOKEN]);
  api.post.mockResolvedValue({ data: {} });
});

describe("a report about wrong details", () => {
  const send = () => {
    render(<ReportInfoModal open onClose={vi.fn()} producerSlug="bakery" />);
    const box = screen.getAllByRole("textbox")[0];
    fireEvent.change(box, { target: { value: "הטלפון שגוי" } });
    fireEvent.submit(box);
  };

  it("sends the token", async () => {
    send();
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/reports/producer-info", expect.any(Object), TOKEN));
    expect(humanCheck).toHaveBeenCalledWith("report", expect.any(HTMLFormElement));
  });

  it("says why it was refused, and any other failure as before", async () => {
    api.post.mockRejectedValueOnce(REFUSED);
    send();
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("refused in words"));
    api.post.mockRejectedValueOnce({ response: { status: 500 } });
    fireEvent.submit(screen.getAllByRole("textbox")[0]);
    await waitFor(() => expect(toastError).toHaveBeenLastCalledWith("toasts.error"));
  });
});

it("a category request sends the token", async () => {
  render(<CategoryRequestModal open onClose={vi.fn()} />);
  const box = screen.getAllByRole("textbox")[0];
  fireEvent.change(box, { target: { value: "דבש ומוצריו" } });
  fireEvent.submit(box);
  await waitFor(() => expect(api.post).toHaveBeenCalledWith("/category-requests", expect.any(Object), TOKEN));
  expect(humanCheck).toHaveBeenCalledWith("category_request", expect.any(HTMLFormElement));
});

describe("photos", () => {
  const pick = (kind) => {
    const { container } = render(<ReviewPhotoPicker value={[]} onChange={vi.fn()} kind={kind} />);
    // eslint-disable-next-line testing-library/no-container, testing-library/no-node-access -- a hidden file input has no role or label
    fireEvent.change(container.querySelector("input[type=file]"), { target: { files: [photo()] } });
  };

  it("a sample-page request photo sends the token", async () => {
    pick("request");
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/upload/request-photo", expect.any(FormData), TOKEN));
  });

  it("a review photo does not ask: its sender is signed in", async () => {
    pick("review");
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/upload/review-photo", expect.any(FormData)));
    expect(humanCheck).not.toHaveBeenCalled();
  });
});

it("the presence check keeps its long timeout beside the token", async () => {
  const host = document.createElement("form");
  await readSite("https://example.com", host);
  await readShot(photo(), host);
  expect(api.post.mock.calls.map((c) => c[2])).toEqual([
    { timeout: 45_000, headers: HEADERS },
    { timeout: 45_000, headers: HEADERS },
  ]);
  expect(humanCheck.mock.calls).toEqual([["signup_import", host], ["signup_import", host]]);
});

it("the pricing photo says why it was refused, not «could not read the photo»", async () => {
  api.post.mockRejectedValue(REFUSED);
  render(<PricingAiFill t={(k) => k} onDraft={vi.fn()} now={{}} />);
  fireEvent.change(screen.getByTestId("pricing-ai-photo-input"), { target: { files: [photo()] } });
  expect(await screen.findByText("refused in words")).toBeInTheDocument();
  expect(api.post).toHaveBeenCalledWith("/pricing/ai-fill-image", expect.any(FormData), TOKEN);
});

it("the duplicate check does not ask about a phone that changed while the token came", async () => {
  vi.useFakeTimers();
  try {
    let give = () => {};
    humanCheck.mockReturnValueOnce(new Promise((resolve) => { give = () => resolve([TOKEN]); }));
    const { rerender } = render(<RegisterIdentityCheck phone="0501234567" />);
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(humanCheck).toHaveBeenCalledWith("identity_check", expect.any(HTMLElement));
    rerender(<RegisterIdentityCheck phone="0507654321" />);
    await act(async () => give());
    expect(api.post).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post.mock.calls[0][2]).toEqual(TOKEN);
  } finally {
    vi.useRealTimers();
  }
});

it("typing another phone takes the old check's box away", async () => {
  vi.useFakeTimers();
  try {
    humanCheck.mockReturnValue(new Promise(() => {}));
    const { rerender } = render(<RegisterIdentityCheck phone="0501234567" />);
    await act(() => vi.advanceTimersByTimeAsync(1000));
    const [first] = humanCheck.mock.calls.map((c) => c[1]);
    expect(first).toBeInTheDocument();
    rerender(<RegisterIdentityCheck phone="0507654321" />);
    expect(first).not.toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

it("asking the owner for access sends its own token", async () => {
  api.post.mockResolvedValueOnce({ data: { match: { owner_email: "o***@example.com" } } });
  render(<RegisterIdentityCheck phone="0501234567" requester={{ name: "דנה", email: "dana@example.com" }} />);
  fireEvent.click(await screen.findByTestId("register-identity-check-request", {}, { timeout: 3000 }));
  await waitFor(() => expect(api.post).toHaveBeenLastCalledWith("/producer-access-request", expect.any(Object), TOKEN));
  expect(humanCheck).toHaveBeenLastCalledWith("access_request", expect.any(HTMLElement));
});

it("the pricing text sends the token", async () => {
  render(<PricingAiFill t={(k) => k} onDraft={vi.fn()} now={{}} />);
  fireEvent.change(screen.getByTestId("pricing-ai-text"), { target: { value: "עוגה ב-100 שקל" } });
  fireEvent.click(screen.getByTestId("pricing-ai-read"));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith("/pricing/ai-fill", expect.any(Object), TOKEN));
  expect(humanCheck).toHaveBeenCalledWith("pricing_fill", expect.any(HTMLElement));
});
