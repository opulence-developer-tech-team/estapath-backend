import config from "../config";
import { AccountNotice, SignUpNotice } from "./enum";

export const BRAND_NAME = config.app.brandName;
// The brand's green and text colours (docs/design/p3-ui/README.md).
export const BRAND_PRIMARY = "#1a5c48";
export const BRAND_DARK = "#0f172a";
// UI-M D: the logo, served by the web app. A PNG, since many mail apps block
// SVG; drawn at twice its shown size (160 × 41) for sharp phone screens.
// docs/design/logo/README.md.
const LOGO_URL = `${config.app.appUrl}/assets/brand/estapath-logo-email.png`;
const LOGO_WIDTH = 160;
const LOGO_HEIGHT = 41;
export const SUPPORT_EMAIL = config.mail.supportEmail;

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);

// One layout for every staff email (onaaga's getOnaagaEmailTemplate).
export const getEstapathEmailTemplate = (content: string, previewText: string) => `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${BRAND_NAME}</title>
</head>
<body style="margin:0;padding:0;background:#F7F7F7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',sans-serif;color:${BRAND_DARK};">
  <span style="display:none;max-height:0;overflow:hidden;">${escapeHtml(previewText)}</span>
  <div style="width:100%;padding:20px 0;">
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e0e0e0;border-radius:8px;overflow:hidden;">
      <div style="padding:24px 32px;border-bottom:1px solid #e0e0e0;font-size:20px;font-weight:700;color:${BRAND_PRIMARY};"><img src="${LOGO_URL}" width="${LOGO_WIDTH}" height="${LOGO_HEIGHT}" alt="${BRAND_NAME}" style="display:block;border:0;height:${LOGO_HEIGHT}px;width:${LOGO_WIDTH}px;"></div>
      <div style="padding:32px;font-size:14px;line-height:1.7;color:#444;">${content}</div>
      <div style="padding:20px 32px;border-top:1px solid #e0e0e0;font-size:12px;color:#888;">
        Questions? Write to <a href="mailto:${SUPPORT_EMAIL}" style="color:${BRAND_PRIMARY};">${SUPPORT_EMAIL}</a>.
      </div>
    </div>
  </div>
</body>
</html>`;

const codeBox = (otp: string) =>
  `<div style="margin:24px 0;padding:24px;text-align:center;background:#f8f8f8;border:1px solid #e0e0e0;border-radius:6px;font-size:32px;letter-spacing:8px;font-weight:700;color:${BRAND_DARK};">${otp}</div>`;

export const getEmailVerificationTemplate = (firstName: string, otp: string, minutes: number) =>
  getEstapathEmailTemplate(
    `<p style="font-size:20px;font-weight:600;color:${BRAND_DARK};">Hi ${escapeHtml(firstName)},</p>
     <p>Use this code to verify your email address and finish setting up ${BRAND_NAME}.</p>
     ${codeBox(otp)}
     <p>The code expires in ${minutes} minutes. If you did not sign up, you can ignore this email.</p>`,
    `Your ${BRAND_NAME} verification code`
  );

export const getPasswordResetTemplate = (firstName: string, otp: string, minutes: number) =>
  getEstapathEmailTemplate(
    `<p style="font-size:20px;font-weight:600;color:${BRAND_DARK};">Hi ${escapeHtml(firstName)},</p>
     <p>Use this code to reset your ${BRAND_NAME} password.</p>
     ${codeBox(otp)}
     <p>The code expires in ${minutes} minutes. If you did not ask for this, ignore this email; your password stays the same.</p>`,
    `Reset your ${BRAND_NAME} password`
  );

// What happened, and what to do if it wasn't you. Never a Google id or email.
export const ACCOUNT_NOTICES: Record<AccountNotice, { subject: string; happened: string; ifNotYou: string }> = {
  [AccountNotice.GoogleJoined]: {
    subject: `Google was joined to your ${BRAND_NAME} account`,
    happened: `You can now open your ${BRAND_NAME} account with Google.`,
    ifNotYou: 'choose a new password with "Forgot password?", then take Google off in Settings, Security.',
  },
  [AccountNotice.GoogleTakenOff]: {
    subject: `Google was taken off your ${BRAND_NAME} account`,
    happened: `Google no longer opens your ${BRAND_NAME} account. Sign in with your email and password.`,
    ifNotYou: 'choose a new password with "Forgot password?".',
  },
  [AccountNotice.FirstPassword]: {
    subject: `Your ${BRAND_NAME} account has a password now`,
    happened: `You can now open your ${BRAND_NAME} account with your email and this password.`,
    ifNotYou: 'choose a new password with "Forgot password?".',
  },
};

export const getAccountNoticeTemplate = (firstName: string, notice: AccountNotice, at: Date, timeZone: string) => {
  const { subject, happened, ifNotYou } = ACCOUNT_NOTICES[notice];
  const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeStyle: "short", timeZone }).format(at);
  return getEstapathEmailTemplate(
    `<p style="font-size:20px;font-weight:600;color:${BRAND_DARK};">Hi ${escapeHtml(firstName)},</p>
     <p>${happened} This was done on ${when}.</p>
     <p>If it wasn't you, ${ifNotYou} You can also write to us at ${SUPPORT_EMAIL}.</p>`,
    subject
  );
};

// Somebody signed up with an email that has an account. Only its inbox learns
// so (19 §D9).
export const SIGN_UP_NOTICES: Record<SignUpNotice, { subject: string; next: string }> = {
  [SignUpNotice.HasAccount]: {
    subject: `You already have an ${BRAND_NAME} account`,
    next: `<a href="${config.app.appUrl}/sign-in" style="color:${BRAND_PRIMARY};">Sign in</a>, or <a href="${config.app.appUrl}/forgot-password" style="color:${BRAND_PRIMARY};">choose a new password</a> if you don't remember yours.`,
  },
  [SignUpNotice.Deactivated]: {
    subject: `Your ${BRAND_NAME} account is turned off`,
    next: "It was turned off. Ask your company's Owner to turn it on again.",
  },
};

export const getSignUpNoticeTemplate = (firstName: string, notice: SignUpNotice) => {
  const { subject, next } = SIGN_UP_NOTICES[notice];
  return getEstapathEmailTemplate(
    `<p style="font-size:20px;font-weight:600;color:${BRAND_DARK};">Hi ${escapeHtml(firstName)},</p>
     <p>Somebody just signed up to ${BRAND_NAME} with this email. It already has an account.</p>
     <p>${next}</p>
     <p>If it wasn't you, nothing has changed, and you can ignore this email.</p>`,
    subject
  );
};

// Every value is escaped, the link too (its "&" must be "&amp;" inside an
// attribute).
export const getInvitationTemplate = (
  organizationName: string,
  inviterName: string,
  roleLabel: string,
  acceptUrl: string,
  expiresInDays: number
) => {
  const organization = escapeHtml(organizationName);
  const link = escapeHtml(acceptUrl);
  return getEstapathEmailTemplate(
    `<p style="font-size:20px;font-weight:600;color:${BRAND_DARK};">You're invited to ${organization}</p>
     <p>${escapeHtml(inviterName)} invited you to join ${organization} on ${BRAND_NAME} as ${escapeHtml(roleLabel)}.</p>
     <p style="margin:28px 0;"><a href="${link}" style="display:inline-block;padding:12px 22px;background:${BRAND_PRIMARY};color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;">Accept invitation</a></p>
     <p>The link works once and expires in ${expiresInDays} days.</p>
     <p style="font-size:12px;color:#888;">If the button doesn't work, copy this link into your browser: <span style="word-break:break-all;">${link}</span></p>`,
    `Join ${organizationName} on ${BRAND_NAME}`
  );
};

// To platform admins when Estapath AI's platform-wide monthly spend reaches
// the warning level or the cap (spec §15 item 3).
export const getAiSpendAlertTemplate = (firstName: string, percent: number, spent: string, cap: string, reached: boolean) =>
  getEstapathEmailTemplate(
    `<p style="font-size:20px;font-weight:600;color:${BRAND_DARK};">${reached ? "Estapath AI is stopped for this month" : `Estapath AI has used ${percent}% of this month's cap`}</p>
     <p>Hello ${escapeHtml(firstName)},</p>
     <p>All organisations together have spent ${escapeHtml(spent)} of the ${escapeHtml(cap)} platform cap this month (${percent}%).</p>
     <p>${reached ? "Every AI request is now refused with a clear message until next month or until the cap is raised (RUNBOOK: AI_PLATFORM_MONTHLY_CAP_USD). The rest of Estapath works as usual." : "At 100% every AI request will be refused until next month. Raise AI_PLATFORM_MONTHLY_CAP_USD before then if needed (RUNBOOK)."}</p>`,
    reached ? "Estapath AI is stopped for this month" : `Estapath AI is at ${percent}% of the platform cap`
  );

// A readable text version of an email for the log transport. Links keep
// their address ("Accept invitation <https://…>"), so invitation links can
// be opened from the log like from an inbox.
export const emailToText = (html: string) =>
  html
    .replace(/<a\s[^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gis, (_, href: string, label: string) => `${label} <${href}>`)
    .replace(/<(?!https?:|mailto:)[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
