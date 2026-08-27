/**
 * Cognito error handling.
 *
 * Two jobs: turn SDK errors into messages a human can act on, and avoid
 * turning them into an account-enumeration oracle.
 */

/** Cognito errors carry the useful discriminator on `name` (legacy: `code`). */
function errorName(error: unknown): string {
  if (typeof error !== "object" || error === null) return "";
  const e = error as { name?: unknown; code?: unknown };
  if (typeof e.name === "string" && e.name) return e.name;
  if (typeof e.code === "string" && e.code) return e.code;
  return "";
}

/**
 * `UserNotConfirmedException` is the one error the login screen must handle
 * as a *route*, not a message: the credentials were right, the account just
 * hasn't verified its email, so the user should be sent to /confirm rather
 * than told to try again.
 */
export function isUserNotConfirmed(error: unknown): boolean {
  return errorName(error) === "UserNotConfirmedException";
}

export function isCodeExpired(error: unknown): boolean {
  return errorName(error) === "ExpiredCodeException";
}

const MESSAGES: Record<string, string> = {
  // --- login ---
  // Deliberately identical for "no such user" and "wrong password". Cognito's
  // "prevent user existence errors" setting (on by default for new app
  // clients) already collapses UserNotFoundException into
  // NotAuthorizedException server-side; mapping both to one string here means
  // we don't reintroduce the leak if that setting is ever turned off.
  NotAuthorizedException: "Incorrect email or password.",
  UserNotFoundException: "Incorrect email or password.",
  PasswordResetRequiredException:
    "This account needs a password reset before you can sign in.",

  // --- signup ---
  // Note: this one genuinely does confirm an account exists, and there is no
  // way around it with Cognito's self-service signup — the pool has to reject
  // a duplicate. Documented as a known limitation rather than papered over.
  UsernameExistsException: "An account with this email already exists.",
  InvalidPasswordException:
    "That password doesn't meet the requirements. Use at least 8 characters with upper and lower case, a number, and a symbol.",
  InvalidParameterException: "Check the details you entered and try again.",

  // --- confirmation codes ---
  CodeMismatchException: "That code isn't right. Check it and try again.",
  ExpiredCodeException: "That code has expired. Request a new one.",

  // --- throttling / availability ---
  LimitExceededException: "Too many attempts. Wait a moment and try again.",
  TooManyRequestsException: "Too many attempts. Wait a moment and try again.",
  TooManyFailedAttemptsException:
    "Too many failed attempts. Wait a moment and try again.",
  NetworkError: "Couldn't reach the authentication service. Check your connection.",
};

export function getAuthErrorMessage(error: unknown): string {
  const name = errorName(error);
  if (name && MESSAGES[name]) return MESSAGES[name];

  // Never surface a raw SDK error string to the user — they leak internals and
  // read as a crash. Log it so it's still debuggable.
  if (process.env.NODE_ENV !== "test") {
    console.error("Unhandled Cognito error:", error);
  }
  return "Something went wrong. Please try again.";
}
