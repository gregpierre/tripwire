// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { cognitoError, createAuthStubs } from "@/test/auth-harness";

const push = vi.fn();
let searchParams = new URLSearchParams({ email: "new@example.com" });
const auth = createAuthStubs();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => searchParams,
}));

vi.mock("@/lib/auth/auth-context", () => ({
  useAuth: () => auth,
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const { ConfirmForm } = await import("./confirm-form");
const { toast } = await import("sonner");

beforeEach(() => {
  vi.clearAllMocks();
  searchParams = new URLSearchParams({ email: "new@example.com" });
});

async function enterCode(code: string) {
  const user = userEvent.setup();
  await user.click(screen.getByLabelText(/verification code/i));
  await user.keyboard(code);
  return user;
}

describe("ConfirmForm", () => {
  it("shows which address the code was sent to", () => {
    render(<ConfirmForm />);
    expect(screen.getByText("new@example.com")).toBeInTheDocument();
  });

  /**
   * confirmRegistration verifies the account but does NOT sign the user in —
   * that needs the password, which the app deliberately doesn't retain. So
   * the correct destination is /login, flagged so it can explain why.
   */
  it("verifies, then sends the user to log in with a success flag", async () => {
    auth.confirmSignup.mockResolvedValue(undefined);
    render(<ConfirmForm />);

    const user = await enterCode("123456");
    await user.click(screen.getByRole("button", { name: /verify account/i }));

    await waitFor(() =>
      expect(auth.confirmSignup).toHaveBeenCalledWith("new@example.com", "123456"),
    );
    expect(push).toHaveBeenCalledWith("/login?confirmed=1&email=new%40example.com");
  });

  it("keeps a wrong code on screen so it can be corrected", async () => {
    auth.confirmSignup.mockRejectedValue(cognitoError("CodeMismatchException"));
    render(<ConfirmForm />);

    const user = await enterCode("123456");
    await user.click(screen.getByRole("button", { name: /verify account/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/isn't right/i);
    expect(push).not.toHaveBeenCalled();
    // Still there — retyping one wrong digit beats retyping all six.
    expect(screen.getByLabelText(/verification code/i)).toHaveValue("123456");
  });

  /**
   * An expired code, unlike a wrong one, can never become correct — so
   * clearing it points the user at "resend" rather than at retrying digits
   * that are guaranteed to fail.
   */
  it("clears an expired code and says it expired", async () => {
    auth.confirmSignup.mockRejectedValue(cognitoError("ExpiredCodeException"));
    render(<ConfirmForm />);

    const user = await enterCode("123456");
    await user.click(screen.getByRole("button", { name: /verify account/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/expired/i);
    await waitFor(() =>
      expect(screen.getByLabelText(/verification code/i)).toHaveValue(""),
    );
  });

  it("resends a code and confirms it was sent", async () => {
    auth.resendCode.mockResolvedValue(undefined);
    render(<ConfirmForm />);

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /resend code/i }));

    await waitFor(() => expect(auth.resendCode).toHaveBeenCalledWith("new@example.com"));
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining("new@example.com"));
  });

  it("blocks submission of a short code without calling Cognito", async () => {
    render(<ConfirmForm />);

    const user = await enterCode("123");
    await user.click(screen.getByRole("button", { name: /verify account/i }));

    expect(await screen.findByText(/6 digits/i)).toBeInTheDocument();
    expect(auth.confirmSignup).not.toHaveBeenCalled();
  });

  /**
   * Reaching /confirm with no ?email (bookmark, hand-typed URL) means we
   * don't know which account to verify. Asking for the address here would
   * amount to a second signup form; redirecting is clearer.
   */
  it("sends the user back to signup when no email is in the URL", () => {
    searchParams = new URLSearchParams();
    render(<ConfirmForm />);

    expect(screen.getByRole("link", { name: /go to signup/i })).toHaveAttribute(
      "href",
      "/signup",
    );
    expect(screen.queryByLabelText(/verification code/i)).not.toBeInTheDocument();
  });
});
