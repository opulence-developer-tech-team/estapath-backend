const hasBackslashOrControl = (value: string) => [...value].some((char) => char === "\\" || char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f);

/**
 * A path on our own app, or undefined. The same rules as the web app's
 * safeRedirect (src/utils/auth.ts there): browsers treat "\" like "/" and drop
 * control characters, so "/\evil.com" and "/<tab>/evil.com" would leave the
 * site, as written or percent-encoded; "/..//evil.com" comes down to
 * "//evil.com".
 */
export const safePath = (value: unknown): string | undefined => {
  if (typeof value !== "string" || value.length > 2000 || !value.startsWith("/") || value.startsWith("//")) return undefined;
  try {
    if (hasBackslashOrControl(value) || hasBackslashOrControl(decodeURIComponent(value))) return undefined;
    const origin = "http://app.invalid";
    const url = new URL(value, origin);
    return url.origin === origin && !url.pathname.startsWith("//") ? value : undefined;
  } catch {
    return undefined;
  }
};
