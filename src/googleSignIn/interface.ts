import { Document, Types } from "mongoose";
import { GooglePage, GoogleSignInStage } from "./enum";
import { IUser } from "../user/interface";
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
  usedAt?: Date;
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
}

// GET /auth/google/pending.
export interface IGooglePending {
  page: GooglePage;
  email?: string;
  companyName?: string;
  askFirstName?: boolean;
  askLastName?: boolean;
}

export interface IGoogleSettings {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  keysAddress: string;
}
