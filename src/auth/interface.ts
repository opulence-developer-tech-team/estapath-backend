import { OtpCheckResult, UserOtpField } from "./enum";
import { IPublicOrganization } from "../organization/interface";
import { ICreateUserInput, IPublicUser, IUser } from "../user/interface";
import { ISession } from "../session/interface";
import { SessionPrincipalType } from "../session/enum";
import { ISessionTokens } from "../utils/interface";

export interface ICompanyInput {
  organizationName: string;
  country: string;
  currency: string;
  timezone: string;
}

// The first Owner of a company that signs itself up.
export type INewOwner = Omit<ICreateUserInput, "organizationId" | "role">;

export interface ISignUpInput extends ICompanyInput {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export interface IEmailVerifyInput {
  email: string;
  otp: string;
  // In a browser that isn't the one that signed up, one of these (19 §D9).
  password?: string;
  newPassword?: string;
  confirmPassword?: string;
}

// The code is right; the password is asked for.
export interface IPasswordNeeded {
  email: string;
  companyName: string;
}

export interface IEmailInput {
  email: string;
}

export interface ILoginInput {
  email: string;
  password: string;
}

export interface IFirstPasswordInput {
  otp: string;
  newPassword: string;
  confirmPassword: string;
}

export interface IResetPasswordInput {
  email: string;
  otp: string;
  newPassword: string;
  confirmPassword: string;
}

// Returned when the next step is entering an emailed code.
export interface IPendingVerification {
  email: string;
  resendAvailableInSeconds: number;
}

export interface IIssuedOtp {
  otp: string;
  otpHash: string;
  expiration: Date;
}

export interface IAuthenticatedPayload {
  user: IPublicUser;
  organization: IPublicOrganization;
}

// How this person can get in (Settings, Security).
export interface IWaysIn {
  hasPassword: boolean;
  google: { email: string; joinedAt: Date } | null;
  googleOffered: boolean;
}

// The user fields holding one kind of emailed code.
export interface IOtpFields {
  hash: UserOtpField;
  expiration: UserOtpField;
  attempts: UserOtpField;
}

// A session written but whose cookies are not set yet (authService.createSession).
export interface IStartedSession {
  session: ISession;
  principalType: SessionPrincipalType;
  tokens: ISessionTokens;
}

// The outcome of an email verification code, with the account when known.
export interface IEmailVerificationCheck {
  result: OtpCheckResult;
  user: IUser | null;
}
