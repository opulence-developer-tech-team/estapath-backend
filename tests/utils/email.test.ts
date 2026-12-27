import { describe, expect, it } from "vitest";
import {
  emailToText,
  getAiSpendAlertTemplate,
  getEmailVerificationTemplate,
  getEstapathEmailTemplate,
  getInvitationTemplate,
  getPasswordResetTemplate,
} from "../../src/utils/template";
import config from "../../src/config";

const LOGO_URL = `${config.app.appUrl}/assets/brand/estapath-logo-email.png`;

// P1-QA: with MAIL_TRANSPORT=log the invitation email was printed without its
// link (tags were stripped), so invitations couldn't be accepted locally.
describe("email text for the log transport", () => {
  const acceptUrl = "http://localhost:3000/accept-invite?token=abc123&x=1";

  it("keeps the invitation link", () => {
    const text = emailToText(getInvitationTemplate("Demo Estates Ltd", "Ada Obi", "Sales rep", acceptUrl, 7));
    expect(text).toContain(`Accept invitation <${acceptUrl}>`);
    expect(text).not.toMatch(/<(?!https?:|mailto:)[a-z]/i);
  });

  it("shows the link as plain text in the email itself, for mail apps that hide buttons", () => {
    const text = emailToText(getInvitationTemplate("Demo Estates Ltd", "Ada Obi", "Sales rep", acceptUrl, 7));
    expect(text).toContain(`copy this link into your browser: ${acceptUrl}`);
  });

  // Phase 7 Stage 1 (1D.4): the whole paragraph broke in the middle of words.
  it("may break the link anywhere, and never a word, in every email", () => {
    const emails = [
      getInvitationTemplate("Demo Estates Ltd", "Ada Obi", "Sales rep", acceptUrl, 7),
      getEmailVerificationTemplate("Ada", "482913", 10),
      getPasswordResetTemplate("Ada", "482913", 10),
      getAiSpendAlertTemplate("Ada", 80, "USD 16", "USD 20", false),
    ];
    const breaking = emails.map((html) => [...html.matchAll(/<(\w+)[^>]*(?:word-break|overflow-wrap|word-wrap|line-break|hyphens)[^>]*>([^<]*)/g)].map((match) => [match[1], match[2]]));
    expect(breaking).toEqual([[["span", acceptUrl.replace("&", "&amp;")]], [], [], []]);
  });

  it("keeps the whole code email, untruncated", () => {
    const text = emailToText(getEmailVerificationTemplate("Ada", "482913", 10));
    expect(text).toContain("482913");
    expect(text).toContain("The code expires in 10 minutes.");
  });
});

// P1-SEC: text people type (names, company names) is shown as text in every
// email, never as markup.
describe("emails escape what people type", () => {
  const PAYLOADS = ['<script>alert("x")</script>', '<img src=x onerror="alert(1)">', '"><a href="javascript:alert(1)">go</a>'];

  const emails = (value: string) => [
    getEmailVerificationTemplate(value, "482913", 10),
    getPasswordResetTemplate(value, "482913", 10),
    getInvitationTemplate(value, value, "Sales rep", "http://localhost:3000/accept-invite?token=abc", 7),
    getEstapathEmailTemplate("<p>Body</p>", value),
  ];

  it.each(PAYLOADS)("%s comes out as plain text", (payload) => {
    for (const html of emails(payload)) {
      expect(html).not.toContain("<script");
      // The logo is the email's only image (UI-M D); nothing typed becomes one.
      expect(html.match(/<img\b[^>]*>/g)).toEqual([expect.stringContaining(`src="${LOGO_URL}"`)]);
      expect(html).not.toMatch(/<a[^>]+href="javascript:/i);
      expect(html).not.toMatch(/<[^>]*\sonerror=/i);
      expect(html).toContain(payload.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"));
    }
  });
});

// UI-M D: every email carries the new logo (a PNG from the web app, since many
// mail apps block SVG), named for screen readers and for mail apps that
// don't load images, and the brand's green and text colours.
describe("emails show the Estapath logo", () => {
  const emails = [
    getEmailVerificationTemplate("Ada", "482913", 10),
    getPasswordResetTemplate("Ada", "482913", 10),
    getInvitationTemplate("Demo Estates Ltd", "Ada Obi", "Sales rep", "http://localhost:3000/accept-invite?token=abc", 7),
  ];

  it.each(emails.map((html, index) => [index, html]))("email %i has the logo image with its name", (_, html) => {
    expect(html).toMatch(new RegExp(`<img src="${LOGO_URL.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}" width="160" height="41" alt="Estapath"`));
  });

  it("uses the brand green and text colours, not the old ones", () => {
    for (const html of emails) {
      expect(html).toContain("#1a5c48");
      expect(html).not.toContain("#0F5132");
      expect(html).not.toContain("#0A0A0A");
    }
  });
});
