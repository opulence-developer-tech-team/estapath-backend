import { Document, Types } from "mongoose";
import { GooglePage, GoogleSignInStage } from "./enum";
import { IUser, IUserWithOrganization } from "../user/interface";
import { ICompanyInput, IStartedSession } from "../auth/interface";
import { IOrganization } from "../organization/interface";

export interface IGoogleSignIn extends Document {
  _id: Types.ObjectId;
  stage: GoogleSignInStage;
  handleHash: string;
  // While it waits for Google.
  state?: string;
  nonce?: string;
  codeVerifier?: string;
  // A checked path of our own app, or nothing: the person's home.
  returnTo?: string;
  // Once Google has answered: what the finishing page shows, and who proved it.
  page?: GooglePage;
  sub?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  companyName?: string;
  joinUserId?: Types.ObjectId;
  joinSessionId?: Types.ObjectId;
  // A finishing page of somebody who was joining from Settings.
  joining?: boolean;
  usedAt?: Date;
  finishedUserId?: Types.ObjectId;
  finishedSessionId?: Types.ObjectId;
  expiresAt: Date;
  createdAt: Date;
}

// Who Google says this is, after every check of 19 §D3.
export interface IGooglePerson {
  sub: string;
  email: string;
  // Only as Google gave them, and only if they fit: never cut or split.
  firstName?: string;
  lastName?: string;
}

export interface IGoogleReturnQuery {
  code?: string;
  state?: string;
  iss?: string;
  error?: string;
}

export interface IGoogleStartInput {
  redirectTo?: string;
}

export interface IStartedGoogleSignIn {
  handle: string;
  url: string;
}

// Where somebody who came back from Google goes: straight in, or to a page.
export interface IGoogleDecision {
  page?: GooglePage;
  signIn?: { user: IUser; organization: IOrganization };
  companyName?: string;
  // The sign-up with this email that nobody finished (row 9).
  unfinished?: IUser;
  // Whose password is asked for (row 2).
  account?: IUserWithOrganization;
}

// POST /auth/google/finish: the password once, or a company.
export interface IFinishCompanyInput extends ICompanyInput {
  firstName?: string;
  lastName?: string;
}
export interface IGoogleFinishInput extends Partial<IFinishCompanyInput> {
  password?: string;
}
export interface IPasswordInput {
  password: string;
}

// In; or finished before (the answer was lost); or no longer what the page said.
export interface IGoogleFinished {
  in?: IUserWithOrganization & { organization: IOrganization; started: IStartedSession };
  again?: boolean;
  changed?: IGoogleDecision;
}

// GET /auth/google/pending.
export interface IGooglePending {
  page: GooglePage;
  email?: string;
  companyName?: string;
  // The page asked for before Google; always a path of our own app.
  returnTo?: string;
  joining?: boolean;
  askFirstName?: boolean;
  askLastName?: boolean;
}

export interface IGoogleSettings {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  keysAddress: string;
}
