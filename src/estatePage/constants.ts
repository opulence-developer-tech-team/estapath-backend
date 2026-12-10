import { CLICK_TTL_SECONDS } from "../trackedLink/constants";

// An estate page address: the estate's name in lower case and a random tail.
export const PAGE_SLUG_REGEX = /^[a-z0-9-]{3,60}$/;
export const PAGE_SLUG_TAIL = 5;
export const PAGE_SLUG_NAME_MAX = 40;
export const PAGE_SLUG_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";

// A share from the app: 10 letters and digits on the link (?s=).
export const SHARE_CODE_LENGTH = 10;
export const SHARE_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
export const SHARE_CODE_REGEX = /^[A-Za-z0-9]{10}$/;

export const PAGE_LIMITS = {
  estatesPerShare: 10,
  statsDefaultDays: 30,
  statsMaxDays: 400,
  slugAttempts: 5,
} as const;

// Visits are kept as long as link clicks, then removed by the database.
export const VISIT_TTL_SECONDS = CLICK_TTL_SECONDS;

export const PAGE_NOT_AVAILABLE = "This estate page isn't available.";

// The page a buyer sees when the WhatsApp button's estate page is gone:
// plain, no script, nothing from the request echoed back.
export const PAGE_GONE_HTML = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Estate page not available</title></head><body><p>This estate page isn't available.</p></body></html>`;

// The WhatsApp message a buyer sends from the page (before any ref code).
export const pageMessage = (estateName: string) => `Hi, I'm interested in ${estateName}`.slice(0, 121);
