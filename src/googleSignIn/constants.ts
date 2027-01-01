// Google's settings document names its other addresses.
export const GOOGLE_ACCOUNTS = "https://accounts.google.com";
export const GOOGLE_SETTINGS_PATH = "/.well-known/openid-configuration";
// Both are Google's own, by its documentation.
export const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
// The name and the email, and nothing else.
export const GOOGLE_SCOPE = "openid email profile";

export const GOOGLE_PATHS = {
  // The cookies go to these routes only.
  cookies: "/api/v1/auth/google",
  return: "/api/v1/auth/google/return",
  // The web app's finishing page.
  finishing: "/google",
} as const;

export const GOOGLE_LIMITS = {
  startMinutes: 10,
  finishMinutes: 30,
  // A token made longer ago is refused; a minute is allowed for clocks.
  tokenAgeSeconds: 10 * 60,
  clockSeconds: 60,
  subject: 255,
  // A key we don't know makes us fetch the keys again, this often at most.
  newKeysEveryMs: 60_000,
  // Kept this long when Google doesn't say.
  cacheSeconds: 3600,
  name: 60,
} as const;
