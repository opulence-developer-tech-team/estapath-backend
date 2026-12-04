import { Types } from "mongoose";
import TestAgent from "supertest/lib/agent";

// What globalSetup hands every test worker.
declare module "vitest" {
  export interface ProvidedContext {
    mongoUri: string;
  }
}

// Test-only models used to exercise the plugins on their own.
export interface ITestTag {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  name: string;
}

export interface ITestWidget {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  name: string;
  count: number;
  tagId?: Types.ObjectId;
}

export interface ITestEntry {
  _id: Types.ObjectId;
  amount: number;
}

export interface ITestRecord {
  _id: Types.ObjectId;
  name: string;
  isDeleted: boolean;
}

// API test helpers.
export interface ISignUpOverrides {
  organizationName?: string;
  country?: string;
  currency?: string;
  timezone?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
}

export interface ISignedUpAccount {
  agent: TestAgent;
  email: string;
  password: string;
  user: { id: string; role: string; email: string };
  organization: { id: string; name: string; currency: string };
}

// A route found in Express's router stack (tests/api/input.test.ts).
export interface IListedRoute {
  method: string;
  path: string;
}
