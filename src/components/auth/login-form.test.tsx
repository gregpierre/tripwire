// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { cognitoError, createAuthStubs } from "@/test/auth-harness";

const push = vi.fn();
let searchParams = new URLSearchParams();
const auth = createAuthStubs();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => searchParams,
}));

vi.mock("@/lib/auth/auth-context", () => ({
  useAuth: () => auth,
}));

const { LoginForm } = await import("./login-form");

beforeEach(() => {
  vi.clearAllMocks();
  searchParams = new URLSearchParams();
});

async function fillAndSubmit(email: string, password: string) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(/email/i), email);
  await user.type(screen.getByLabelText(/password/i), password);
  await user.click(screen.getByRole("button", { name: /log in/i }));
  return user;
}

describe("LoginForm", () => {
  it("signs in and redirects to the dashboard", async () => {
    auth.login.mockResolvedValue({ sub: "s", email: "a@example.com", emailVerified: true });
    render(<LoginForm />);

    await fillAndSubmit("a@example.com", "Str0ng!pass");

    await waitFor(() =>
      expect(auth.login).toHaveBeenCalledWith("a@example.com", "Str0ng!pass"),
    );
    expect(push).toHaveBeenCalledWith("/dashboard");
  });

  it("blocks submission and shows a message for a malformed email", async () => {
    render(<LoginForm />);

    await fillAndSubmit("not-an-email", "whatever");

    expect(await screen.findByText(/valid email address/i)).toBeInTheDocument();
    expect(auth.login).not.toHaveBeenCalled();
  });

  /**
   * The security-relevant assertion: a failed login must not reveal whether
   * the account exists.
   */
  it("shows an identical, non-revealing message for bad credentials", async () => {
    auth.login.mockRejectedValue(cognitoError("NotAuthorizedException"));
    render(<LoginForm />);

    await fillAndSubmit("a@example.com", "wrong");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Incorrect email or password.");
    expect(alert).not.toHaveTextContent(/exist|found|registered|no account/i);
    expect(push).not.toHaveBeenCalled();
  });

  /**
   * An unconfirmed account is not a credential failure — the password was
   * right, the email was just never verified. Showing "incorrect password"
   * here would be both wrong and a dead end.
   */
  it("routes an unconfirmed account to /confirm instead of showing an error", async () => {
    auth.login.mockRejectedValue(cognitoError("UserNotConfirmedException"));
    render(<LoginForm />);

    await fillAndSubmit("new@example.com", "Str0ng!pass");

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/confirm?email=new%40example.com"),
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("prefills the email and confirms success when arriving from /confirm", () => {
    searchParams = new URLSearchParams({ confirmed: "1", email: "a@example.com" });
    render(<LoginForm />);

    expect(screen.getByLabelText(/email/i)).toHaveValue("a@example.com");
    expect(screen.getByText(/your account is verified/i)).toBeInTheDocument();
  });

  it("returns the user to where they were headed after signing in", async () => {
    searchParams = new URLSearchParams({ next: "/tokens/tok_a71f03" });
    auth.login.mockResolvedValue({ sub: "s", email: "a@example.com", emailVerified: true });
    render(<LoginForm />);

    await fillAndSubmit("a@example.com", "Str0ng!pass");

    await waitFor(() => expect(push).toHaveBeenCalledWith("/tokens/tok_a71f03"));
  });

  /**
   * Open-redirect guard. Without it, an attacker could send a phishing link to
   * OUR login page carrying ?next=https://evil.example — the victim signs in
   * for real, then gets bounced to the attacker's site at the exact moment
   * their guard is down and they trust what they're looking at.
   */
  it.each([
    ["absolute URL", "https://evil.example/steal"],
    ["protocol-relative", "//evil.example"],
    ["backslash trick", "/\\evil.example"],
    ["javascript scheme", "javascript:alert(1)"],
  ])("refuses to redirect off-site via ?next (%s)", async (_label, next) => {
    searchParams = new URLSearchParams({ next });
    auth.login.mockResolvedValue({ sub: "s", email: "a@example.com", emailVerified: true });
    render(<LoginForm />);

    await fillAndSubmit("a@example.com", "Str0ng!pass");

    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(push).toHaveBeenCalledWith("/dashboard");
    expect(push).not.toHaveBeenCalledWith(next);
  });

  it("disables the submit button while signing in", async () => {
    let resolveLogin: (u: never) => void = () => {};
    auth.login.mockReturnValue(new Promise((r) => { resolveLogin = r; }));
    render(<LoginForm />);

    await fillAndSubmit("a@example.com", "Str0ng!pass");

    const button = screen.getByRole("button", { name: /signing in/i });
    await waitFor(() => expect(button).toBeDisabled());

    resolveLogin(undefined as never);
  });
});
