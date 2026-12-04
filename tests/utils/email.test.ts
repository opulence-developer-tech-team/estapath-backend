import { describe, expect, it } from "vitest";
import {
  emailToText,
  getEmailVerificationTemplate,
  getEstapathEmailTemplate,
  getInvitationTemplate,
  getPasswordResetTemplate,
} from "../../src/utils/template";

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
    const html = getInvitationTemplate("Demo Estates Ltd", "Ada Obi", "Sales rep", acceptUrl, 7);
    expect(html).toContain(`copy this link into your browser: ${acceptUrl.replace("&", "&amp;")}`);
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
      expect(html).not.toContain("<img");
      expect(html).not.toMatch(/<a[^>]+href="javascript:/i);
      expect(html).not.toMatch(/<[^>]*\sonerror=/i);
      expect(html).toContain(payload.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"));
    }
  });
});
