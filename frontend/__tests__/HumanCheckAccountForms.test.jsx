/**
 * MEH-4467 — the consumer sign-up and «forgot password» send the robot check's
 * token, and a refusal is said in words instead of the generic error.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import ForgotPasswordClient from "@/app/[locale]/forgot-password/ForgotPasswordClient";
import { AuthProvider, useAuth } from "@/lib/auth-context";
import api from "@/lib/api";

const TOKEN = { headers: { "X-Human-Check": "token-1" } };
const humanCheck = vi.hoisted(() => vi.fn());
vi.mock("@/lib/human-check", () => ({ startHumanCheck: () => {}, humanCheck }));
vi.mock("next-intl", () => ({
  useTranslations: () => Object.assign((key) => key, { rich: (key) => key }),
  useLocale: () => "he",
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children }) => <span>{children}</span>,
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/",
}));
vi.mock("@/components/auth/AuthFormLayout", () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn(() => Promise.reject(new Error("no token"))),
    post: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  humanCheck.mockResolvedValue([TOKEN]);
  api.post.mockResolvedValue({ data: {} });
});

describe("forgot password", () => {
  const send = () => {
    render(<ForgotPasswordClient />);
    fireEvent.change(screen.getByTestId("forgot-email"), { target: { value: "dana@example.com" } });
    fireEvent.click(screen.getByTestId("forgot-submit"));
  };

  it("sends the token, asked for inside its own form", async () => {
    send();
    await screen.findByTestId("forgot-sent");
    expect(api.post).toHaveBeenCalledWith("/auth/forgot-password", { email: "dana@example.com" }, TOKEN);
    expect(humanCheck).toHaveBeenCalledWith("forgot_password", expect.any(HTMLFormElement));
  });

  it("shows the server's refusal, not «could not send»", async () => {
    api.post.mockRejectedValue({
      response: { status: 403, data: { detail: { code: "human_check_failed", message: "refused in words" } } },
    });
    send();
    expect(await screen.findByText("refused in words")).toBeInTheDocument();
    expect(screen.queryByTestId("forgot-sent")).toBeNull();
  });
});

function SignUp() {
  const { register } = useAuth();
  return (
    <form data-testid="signup" onSubmit={(e) => { e.preventDefault(); register({ email: "a@example.com" }, e.currentTarget); }} />
  );
}

it("the consumer sign-up sends the token, asked for inside the form it was given", async () => {
  render(<AuthProvider><SignUp /></AuthProvider>);
  fireEvent.submit(await screen.findByTestId("signup"));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith("/auth/register", { email: "a@example.com" }, TOKEN));
  expect(humanCheck).toHaveBeenCalledWith("signup", screen.getByTestId("signup"));
});
