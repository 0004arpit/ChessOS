/**
 * Fixed sign-in error codes. /auth/callback redirects to /login?error=<code>, and /login renders
 * only these messages. Nothing from the query string (or a provider's error_description) is ever
 * shown to the user, so a crafted link can't put arbitrary text on our login page.
 */
export const LOGIN_ERROR_MESSAGES = {
  invalid_link: "That sign-in link is malformed. Please start again.",
  missing_code: "That sign-in link is incomplete. Please start again.",
  access_denied: "Sign-in was cancelled.",
  provider_error: "The sign-in provider reported an error. Please try again.",
  exchange_failed: "That sign-in link is invalid or expired. Please try again.",
} as const;

export type LoginErrorCode = keyof typeof LOGIN_ERROR_MESSAGES;

const GENERIC_MESSAGE = "Sign-in failed. Please try again.";

/** Message for an `?error=` value: a fixed string for known codes, a generic one otherwise. */
export function loginErrorMessage(code: unknown): string | null {
  if (typeof code !== "string" || code.length === 0) return null;
  return Object.hasOwn(LOGIN_ERROR_MESSAGES, code) ? LOGIN_ERROR_MESSAGES[code as LoginErrorCode] : GENERIC_MESSAGE;
}
