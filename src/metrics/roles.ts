import { Types } from "mongoose";
import { AuditEvent } from "../auditEvent/entity";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { User } from "../user/entity";
import { Role } from "../user/enum";
import { WasRep } from "./interface";

interface IMember {
  _id: Types.ObjectId;
  role: Role;
}

interface IRoleChange {
  at: Date;
  from: Role;
}

/**
 * Who was a sales rep, and when (16 §7.3). A person's role now is on the
 * person; each change is in the activity log, written with the change and
 * never edited. The role at a moment is what the first change after it
 * changed from, or the role now. A caller that reads the team anyway gives it.
 */
export const readRoles = async (team?: PromiseLike<IMember[]>): Promise<WasRep> => {
  const [users, events] = await Promise.all([
    team ?? User.find().select("role").lean<IMember[]>(),
    AuditEvent.find({ entity: AuditEntity.User, action: AuditAction.UserRoleChanged }).select("entityId details.from createdAt").sort({ createdAt: 1, _id: 1 }).lean(),
  ]);
  const roles = new Map(users.map((user) => [String(user._id), user.role]));
  const changes = new Map<string, IRoleChange[]>();
  for (const event of events) {
    const change = { at: event.createdAt, from: event.details?.from as Role };
    const theirs = changes.get(String(event.entityId));
    if (theirs) theirs.push(change);
    else changes.set(String(event.entityId), [change]);
  }
  return (userId, at) => (changes.get(userId)?.find((change) => change.at > at)?.from ?? roles.get(userId)) === Role.SalesRep;
};
