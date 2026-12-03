import { describe, expect, it } from "vitest";
import { emailToText, getEmailVerificationTemplate, getInvitationTemplate } from "../../src/utils/template";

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
    expect(html).toContain(`copy this link into your browser: ${acceptUrl}`);
  });

  it("keeps the whole code email, untruncated", () => {
    const text = emailToText(getEmailVerificationTemplate("Ada", "482913", 10));
    expect(text).toContain("482913");
    expect(text).toContain("The code expires in 10 minutes.");
  });
});
