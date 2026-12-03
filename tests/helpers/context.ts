import { Types } from "mongoose";
import { requestContext } from "../../src/utils/requestContext";

// Runs fn as one organisation and awaits it inside the context: a Mongoose
// query runs only when awaited, so returning it un-awaited would run it
// outside the organisation.
export const asOrganization = <T>(organizationId: Types.ObjectId, fn: () => PromiseLike<T>, readOnly = false) =>
  requestContext.runInOrganization(organizationId, async () => await fn(), { readOnly });

export const asPlatform = <T>(fn: () => PromiseLike<T>, platformAdminId = new Types.ObjectId()) =>
  requestContext.runAsPlatform(async () => await fn(), platformAdminId);
