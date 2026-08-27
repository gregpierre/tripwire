// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { cognitoError, createAuthStubs } from "@/test/auth-harness";

const push = vi.fn();
const auth = createAuthStubs();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

vi.mock("@/lib/auth/auth-context", () => ({
  useAuth: () => auth,
}));

const { SignupForm } = await import("./signup-form");

beforeEach(() => {
  vi.clearAllMocks();
});

async function fillAndSubmit(email: string, password: string) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(/email/i), email);
  await user.type(screen.getByLabelText(/password/i), password);
  await user.click(screen.getByRole("button", { name: /sign up/i }));
  return user;
}

describe("SignupForm", () => {
  /**
   * Cognito leaves a new account UNCONFIRMED and emails a code, so signup
   * must hand off to /confirm — and carry the email, or the confirm screen
   * has no idea which account to verify.
   */
  it("creates the account and forwards to /confirm with the email", async () => {
    auth.signup.mockResolvedValue(undefined);
    render(<SignupForm />);

    await fillAndSubmit("new@example.com", "Str0ng!pass");

    await waitFor(() =>
      expect(auth.signup).toHaveBeenCalledWith("new@example.com", "Str0ng!pass"),
    );
    expect(push).toHaveBeenCalledWith("/confirm?email=new%40example.com");
  });

  it("shows the password requirements before the user has erred", () => {
    render(<SignupForm />);
    expect(screen.getByText(/at least 8 characters/i)).toBeInTheDocument();
  });

  it("rejects a weak password without calling Cognito", async () => {
    render(<SignupForm />);

    await fillAndSubmit("new@example.com", "weak");

    expect(await screen.findByText(/8 characters/i)).toBeInTheDocument();
    expect(auth.signup).not.toHaveBeenCalled();
  });

  it("surfaces a duplicate-account error from Cognito", async () => {
    auth.signup.mockRejectedValue(cognitoError("UsernameExistsException"));
    render(<SignupForm />);

    await fillAndSubmit("taken@example.com", "Str0ng!pass");

    expect(await screen.findByRole("alert")).toHaveTextContent(/already exists/i);
    expect(push).not.toHaveBeenCalled();
  });

  it("maps a server-side password rejection to readable guidance", async () => {
    auth.signup.mockRejectedValue(cognitoError("InvalidPasswordException"));
    render(<SignupForm />);

    await fillAndSubmit("new@example.com", "Str0ng!pass");

    expect(await screen.findByRole("alert")).toHaveTextContent(/8 characters/i);
  });

  it("never shows a raw SDK error to the user", async () => {
    auth.signup.mockRejectedValue(cognitoError("SomeInternalAwsException"));
    render(<SignupForm />);

    await fillAndSubmit("new@example.com", "Str0ng!pass");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Something went wrong. Please try again.");
    expect(alert).not.toHaveTextContent(/SomeInternalAwsException|stub/i);
  });
});
