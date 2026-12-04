import { Types } from "mongoose";

export interface IUnverifiedAccount {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
}

export interface ISweepResult {
  removed: number;
  failed: number;
}
