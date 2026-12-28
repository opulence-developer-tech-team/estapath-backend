import type { IOrganization } from "../organization/interface";
import { AsyncLocalStorage } from "async_hooks";
import crypto from "crypto";
import { Types } from "mongoose";
import { ActorType, ContextScope } from "./enum";
import { IRequestContext } from "./interface";

const storage = new AsyncLocalStorage<IRequestContext>();

// Every request, job and script runs inside a context. The tenant plugin
// reads the organisation from it, so a query can never forget the filter
// (07 §1a, correction 1).
class RequestContextUtil {
  public run<T>(context: IRequestContext, fn: () => T): T {
    return storage.run(context, fn);
  }

  public get(): IRequestContext | undefined {
    return storage.getStore();
  }

  // A write's deadline: set when the request starts, extended for money
  // writes (the browser waits longer for those).
  public setDeadline(deadline: number) {
    const context = storage.getStore();
    if (context) context.deadline = deadline;
  }

  // When the request reached the server, before anything was read for it.
  public arrivedAt() {
    return storage.getStore()?.arrivedAt ?? Date.now();
  }

  public deadlinePassed() {
    const deadline = storage.getStore()?.deadline;
    return deadline !== undefined && Date.now() > deadline;
  }

  public getOrganizationId(): Types.ObjectId | undefined {
    return storage.getStore()?.organizationId;
  }

  // Sets the organisation for the rest of this request (auth middleware).
  // The context object is created per request, so this never leaks into
  // another request.
  public setOrganization(organizationId: Types.ObjectId, actorType: ActorType, actorId?: Types.ObjectId) {
    const context = storage.getStore();
    if (!context) throw new Error("No request context to set the organisation on.");
    context.organizationId = organizationId;
    context.scope = ContextScope.Organization;
    context.actorType = actorType;
    context.actorId = actorId;
  }

  public rememberOrganization(organization: IOrganization) {
    const context = storage.getStore();
    if (context && String(context.organizationId) === String(organization._id)) context.organization = organization;
  }

  // The organisation loaded by the sign-in check, if this request still acts for it.
  public knownOrganization(): IOrganization | undefined {
    const context = storage.getStore();
    const organization = context?.organization;
    return organization && String(organization._id) === String(context?.organizationId) ? organization : undefined;
  }

  public setPlatformActor(platformAdminId: Types.ObjectId) {
    const context = storage.getStore();
    if (!context) throw new Error("No request context to set the platform admin on.");
    context.scope = ContextScope.Platform;
    context.actorType = ActorType.PlatformAdmin;
    context.actorId = platformAdminId;
  }

  // Runs fn as one organisation: sign-up after the organisation exists,
  // invitation acceptance, seed scripts, tests, background jobs. A new
  // context object, so the caller's context is unchanged afterwards.
  // Await queries inside fn: a Mongoose query runs only when awaited, so
  // `runInOrganization(id, () => Model.find())` would run it outside.
  public runInOrganization<T>(
    organizationId: Types.ObjectId,
    fn: () => T,
    overrides: Partial<Omit<IRequestContext, "organizationId">> = {},
  ): T {
    const parent = storage.getStore();
    return storage.run(
      {
        requestId: parent?.requestId ?? crypto.randomUUID(),
        actorType: parent?.actorType ?? ActorType.System,
        actorId: parent?.actorId,
        db: parent?.db,
        arrivedAt: parent?.arrivedAt,
        deadline: parent?.deadline,
        ...overrides,
        scope: ContextScope.Organization,
        organizationId,
      },
      fn,
    );
  }

  // Platform admin routes: no organisation; only platform-level collections
  // and allowed unscoped reads work.
  public runAsPlatform<T>(fn: () => T, actorId?: Types.ObjectId): T {
    const parent = storage.getStore();
    return storage.run(
      {
        requestId: parent?.requestId ?? crypto.randomUUID(),
        scope: ContextScope.Platform,
        actorType: actorId ? ActorType.PlatformAdmin : ActorType.System,
        actorId,
        db: parent?.db,
      },
      fn,
    );
  }
}

export const requestContext = new RequestContextUtil();
