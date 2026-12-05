// go.<domain>/<slug>: 7 characters from 62 (07 §4), about 3.5 trillion.
export const SLUG_LENGTH = 7;
export const SLUG_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
export const SLUG_REGEX = /^[A-Za-z0-9]{7}$/;

export const LINK_LIMITS = {
  label: 80,
  adId: 100,
  utmValue: 100,
  linksPerCampaign: 100,
};

// Clicks are kept 400 days, then removed by the database (TTL).
export const CLICK_TTL_SECONDS = 400 * 24 * 60 * 60;

export const UTM_KEYS = ["source", "medium", "campaign", "content", "term"] as const;

// The page a buyer sees when a link is unknown or switched off: plain, no
// script, nothing from the request echoed back.
export const LINK_GONE_HTML = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Link not active</title></head><body><p>This link is no longer active.</p></body></html>`;
