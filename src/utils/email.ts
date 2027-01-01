import nodemailer, { Transporter } from "nodemailer";
import config from "../config";
import Logging from "./loggin";
import { MailTransport } from "./enum";
import { IAccountNoticeInput, ISignUpNoticeInput, IInvitationEmailInput, IOtpEmailInput, IOutboxEmail, ISendEmail } from "./interface";
import { ACCOUNT_NOTICES, getSignUpNoticeTemplate, SIGN_UP_NOTICES, BRAND_NAME, emailToText, getAccountNoticeTemplate, getEmailVerificationTemplate, getInvitationTemplate, getPasswordResetTemplate } from "./template";

const { gmailUser, gmailPass, from, zeptomailApiKey, resendApiKey } = config.mail;

// Gmail transport for development, created only when used.
let gmailTransport: Transporter | null = null;
const getGmailTransport = () => {
  gmailTransport ??= nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: gmailUser, pass: gmailPass },
    pool: true,
    maxConnections: 5,
    maxMessages: 100,
  });
  return gmailTransport;
};

// Emails kept in memory by the "memory" transport: read by tests and, when
// ENABLE_TEST_OUTBOX is on, by the end-to-end tests through the API.
class EmailOutbox {
  private emails: IOutboxEmail[] = [];

  public push(email: ISendEmail) {
    this.emails.push({ ...email, sentAt: new Date() });
    if (this.emails.length > 200) this.emails.shift();
  }

  public forRecipient(email: string) {
    return this.emails.filter((item) => item.receiverEmail === email.toLowerCase());
  }

  public latestFor(email: string) {
    return this.forRecipient(email).at(-1);
  }

  public clear() {
    this.emails = [];
  }
}

export const emailOutbox = new EmailOutbox();

const sendViaGmail = async (input: ISendEmail) => {
  const info = await getGmailTransport().sendMail({
    from: `"${BRAND_NAME} Team" <${gmailUser}>`,
    to: input.receiverEmail,
    subject: input.subject,
    html: input.emailTemplate,
    ...(input.replyTo && { replyTo: input.replyTo }),
  });
  Logging.info(`Email sent via Gmail to ${Logging.mask(input.receiverEmail)} (${info.messageId})`);
};

// Production - ZeptoMail HTTP API
const sendViaZeptoMail = async (input: ISendEmail) => {
  const response = await fetch("https://api.zeptomail.com/v1.1/email", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Zoho-enczapikey ${zeptomailApiKey}`,
    },
    body: JSON.stringify({
      from: { address: from, name: `${BRAND_NAME} Team` },
      to: [{ email_address: { address: input.receiverEmail } }],
      subject: input.subject,
      htmlbody: input.emailTemplate,
      ...(input.replyTo && { reply_to: [{ address: input.replyTo }] }),
    }),
  });
  if (!response.ok) throw new Error(`ZeptoMail failed with status ${response.status}`);
  Logging.info(`Email sent via ZeptoMail to ${Logging.mask(input.receiverEmail)}`);
};

// Fallback - Resend HTTP API
const sendViaResend = async (input: ISendEmail) => {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Bearer ${resendApiKey}`,
    },
    body: JSON.stringify({
      from,
      to: input.receiverEmail,
      subject: input.subject,
      html: input.emailTemplate,
      ...(input.replyTo && { reply_to: input.replyTo }),
    }),
  });
  if (!response.ok) throw new Error(`Resend failed with status ${response.status}`);
  Logging.info(`Email sent via Resend to ${Logging.mask(input.receiverEmail)}`);
};

export const sendEmail = async (input: ISendEmail) => {
  switch (config.mail.transport) {
    case MailTransport.Memory:
      emailOutbox.push(input);
      return;
    case MailTransport.Log:
      emailOutbox.push(input);
      // The whole email, codes and links included, is printed so you can
      // sign up and accept invitations without SMTP. Config refuses this
      // transport in production except on http://localhost (the
      // production-mode walkthrough).
      Logging.info(`[email:log] To ${input.receiverEmail} — ${input.subject}\n${emailToText(input.emailTemplate)}`);
      return;
    case MailTransport.Gmail:
      return sendViaGmail(input);
    case MailTransport.ZeptoMail:
      try {
        return await sendViaZeptoMail(input);
      } catch (error) {
        Logging.warn(`ZeptoMail failed (${(error as Error).message}); falling back to Resend`);
        return sendViaResend(input);
      }
  }
};

// Sent after the transaction commits; a failed email is logged, never thrown
// at the user (they can ask for the code again).
const sendQuietly = (input: ISendEmail) => {
  sendEmail(input).catch((error) => Logging.error(`Email to ${Logging.mask(input.receiverEmail)} failed: ${error.message}`));
};

export const sendEmailVerificationMail = ({ email, firstName, otp }: IOtpEmailInput) =>
  sendQuietly({
    receiverEmail: email,
    subject: `Your ${BRAND_NAME} verification code`,
    emailTemplate: getEmailVerificationTemplate(firstName, otp, config.auth.otpTtlMinutes),
  });

export const sendPasswordResetMail = ({ email, firstName, otp }: IOtpEmailInput) =>
  sendQuietly({
    receiverEmail: email,
    subject: `Reset your ${BRAND_NAME} password`,
    emailTemplate: getPasswordResetTemplate(firstName, otp, config.auth.otpTtlMinutes),
  });

export const sendInvitationMail = (input: IInvitationEmailInput) =>
  sendQuietly({
    receiverEmail: input.email,
    subject: `Join ${input.organizationName} on ${BRAND_NAME}`,
    emailTemplate: getInvitationTemplate(
      input.organizationName,
      input.inviterName,
      input.roleLabel,
      input.acceptUrl,
      input.expiresInDays
    ),
  });

// What just happened to the person's own account, to that account's address.
export const sendAccountNoticeMail = ({ email, firstName, notice, timezone }: IAccountNoticeInput) =>
  sendQuietly({
    receiverEmail: email,
    subject: ACCOUNT_NOTICES[notice].subject,
    emailTemplate: getAccountNoticeTemplate(firstName, notice, new Date(), timezone),
  });

// What nobody is told on screen: that this email has an account (19 §D9).
export const sendSignUpNoticeMail = ({ email, firstName, notice }: ISignUpNoticeInput) =>
  sendQuietly({
    receiverEmail: email,
    subject: SIGN_UP_NOTICES[notice].subject,
    emailTemplate: getSignUpNoticeTemplate(firstName, notice),
  });
