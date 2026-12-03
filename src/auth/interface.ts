import { UserOtpField } from "./enum";
import { IPublicOrganization } from "../organization/interface";
import { IPublicUser } from "../user/interface";

export interface ISignUpInput {
  organizationName: string;
  country: string;
  currency: string;
  timezone: string;
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export interface IEmailVerifyInput {
  email: string;
  otp: string;
}

export interface IEmailInput {
  email: string;
}

export interface ILoginInput {
  email: string;
  password: string;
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

// The user fields holding one kind of emailed code.
export interface IOtpFields {
  hash: UserOtpField;
  expiration: UserOtpField;
  attempts: UserOtpField;
}
